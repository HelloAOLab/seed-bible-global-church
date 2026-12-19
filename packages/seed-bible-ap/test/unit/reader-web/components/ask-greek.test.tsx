import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/preact";
import { renderInHost } from "../../../helpers/TestHost";
import { createTestReaderState } from "../../../helpers/createTestReaderState";
import { ScriptureAskPane } from "../../../../apps/reader-web/src/components/reader/ScriptureAskPane";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

class Mic {
  static current: Mic;
  start() {
    Mic.current = this;
  }
  stop() {
    this.onend();
  }
  abort = vi.fn();
  onresult!: (e: { results: { transcript: string }[][] }) => void;
  onerror!: (e: { error: string }) => void;
  onend!: () => void;
  say(transcript: string) {
    this.onresult({ results: [[{ transcript }]] });
  }
}
const text = "Who wrote this?";
const greek = "Τίς ἔγραψε ταῦτα;";
const reply = "Ὁ μαθητὴς ἔγραψε ταῦτα.";
const english = "The disciple wrote these things.";
const verse = {
  event: "verse",
  verse: "John.21.24",
  label: "John 21:24",
  greek: "ὁ γράψας ταῦτα",
  edition: "wlc-ne1904",
};

async function openPane() {
  vi.stubGlobal("webkitSpeechRecognition", Mic);
  class Utterance {
    constructor(public text: string) {}
  }
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  const audio = Object.assign(new EventTarget(), {
    speak: vi.fn(),
    cancel: vi.fn(),
    getVoices: () => [{ lang: "el-GR" }],
  });
  vi.stubGlobal("speechSynthesis", audio);
  const { state } = await createTestReaderState();
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const response = new Response(
    new ReadableStream({
      start(c) {
        stream = c;
      },
    })
  );
  const ask = vi.fn(async () => response);
  vi.stubGlobal("fetch", ask);
  const r = renderInHost(<ScriptureAskPane state={state} />);
  const send = (event: unknown) => {
    for (const b of new TextEncoder().encode(JSON.stringify(event) + "\n"))
      stream.enqueue(Uint8Array.of(b));
  };
  const click = (name: string) =>
    fireEvent.click(r.getByRole("button", { name }));
  return { r, click, send, ask, audio, close: () => stream.close() };
}

it("dictates an editable question, shows real Greek as it arrives, and speaks only the final Koine reading", async () => {
  const { r, click, send, ask, audio, close } = await openPane();
  click("Speak your question");
  act(() => Mic.current.say(text));
  click("Finish speaking");
  expect((r.getByRole("textbox") as HTMLTextAreaElement).value).toBe(text);
  expect(ask).not.toHaveBeenCalled();
  click("Ask");
  send({ event: "greek-question", question: greek });
  send({ ...verse, stage: "scan" });
  expect((await r.findByText(greek)).lang).toBe("grc");
  await r.findByText("Checking a candidate");
  send({ ...verse, stage: "read" });
  await r.findByText("Reading the passage");
  expect(r.getAllByText(verse.greek)).toHaveLength(1);
  send({
    event: "answer-ready",
    ok: true,
    answer: english,
    greekAnswer: reply,
  });
  await r.findByText(english);
  expect(audio.speak).not.toHaveBeenCalled();
  send({ event: "answer", ok: true, answer: english, greekAnswer: reply });
  close();
  await waitFor(() => expect(audio.speak).toHaveBeenCalledTimes(1));
  expect(audio.speak.mock.calls[0]![0]).toMatchObject({
    text: reply,
    lang: "el-GR",
  });
  expect(r.getByText(reply).lang).toBe("grc");
  click("Stop reading");
  click("Listen in Greek");
  expect(audio.speak).toHaveBeenCalledTimes(2);
  click("Start a new conversation");
  expect(r.queryByText(reply)).toBeNull();
});

it("discards cancelled speech and keeps typing available after permission denial", async () => {
  const { r, click, ask } = await openPane();
  click("Speak your question");
  const old = Mic.current;
  act(() => old.say("interim"));
  click("Cancel");
  act(() => old.say("late result"));
  expect((r.getByRole("textbox") as HTMLTextAreaElement).value).toBe("");
  click("Speak your question");
  act(() => Mic.current.onerror({ error: "not-allowed" }));
  expect(r.getByRole("alert").textContent).toMatch(/microphone access/);
  expect((r.getByRole("textbox") as HTMLTextAreaElement).readOnly).toBe(false);
  expect(ask).not.toHaveBeenCalled();
});

it("withdraws both wordings after a failed final event without playing a provisional answer", async () => {
  const { r, click, send, audio, close } = await openPane();
  click("Speak your question");
  act(() => {
    Mic.current.say(text);
    Mic.current.stop();
  });
  click("Ask");
  send({
    event: "answer-ready",
    ok: true,
    answer: english,
    greekAnswer: reply,
  });
  await r.findByText(reply);
  send({ event: "answer", ok: false, answer: "Not recorded." });
  close();
  await r.findByText("Not recorded.");
  expect(r.queryByText(reply)).toBeNull();
  expect(r.queryByText(english)).toBeNull();
  expect(audio.speak).not.toHaveBeenCalled();
});
