import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/preact";
import { renderInHost } from "../../../helpers/TestHost";
import { createTestReaderState } from "../../../helpers/createTestReaderState";
import { aramaicPhrases } from "../../../../apps/reader-web/src/components/reader/ask-pronunciation";
import { ScriptureAskPane } from "../../../../apps/reader-web/src/components/reader/ScriptureAskPane";

afterEach(() => {
  cleanup();
  localStorage.removeItem("sb.ask.reply-voice.en");
  vi.unstubAllGlobals();
});

class Mic {
  static current: Mic;
  continuous = false;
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

async function openPane(voices = ["el-GR"]) {
  vi.stubGlobal("webkitSpeechRecognition", Mic);
  class Utterance {
    constructor(public text: string) {}
  }
  vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
  const audio = Object.assign(new EventTarget(), {
    speak: vi.fn(),
    cancel: vi.fn(),
    getVoices: () => voices.map((lang) => ({ lang })),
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
  });
  click("Finish speaking");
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

it("keeps the transcript across a browser pause, replaces interim words and waits for explicit Finish", async () => {
  const { r, click, ask } = await openPane();
  click("Speak your question");
  const first = Mic.current;
  expect(first.continuous).toBe(true);
  act(() => {
    first.say("Where did Paul");
    first.onend();
  });
  expect(r.getByText("Finish speaking")).toBeTruthy();
  await waitFor(() => expect(Mic.current).not.toBe(first));
  act(() => {
    first.say("late");
    Mic.current.say("first up here");
    Mic.current.say("first appear");
    Mic.current.onresult({
      results: [
        [{ transcript: "first appear" }],
        [{ transcript: "in the Bible" }],
      ],
    });
  });
  click("Finish speaking");
  click("Ask");
  const args = ask.mock.calls.at(-1) as unknown as [string, RequestInit];
  expect(JSON.parse(String(args[1].body)).question).toBe(
    "Where did Paul first appear in the Bible"
  );
});

it("previews a draft during speech, coalesces changes and never sends the draft to the answer route", async () => {
  const { r, click } = await openPane();
  vi.useFakeTimers();
  try {
    let complete!: (response: Response) => void;
    const preview = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          complete = resolve;
        })
    );
    vi.stubGlobal("fetch", preview);
    click("Speak your question");
    act(() => Mic.current.say("Where did Paul"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(490);
    });
    act(() => Mic.current.say("Where did Saul appear"));
    await act(async () => {
      complete(Response.json({ greek: "ποῦ ὁ Παῦλος;" }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(r.queryByText("ποῦ ὁ Παῦλος;")).toBeNull();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2250);
    });
    await act(async () => {
      complete(Response.json({ greek: "ποῦ ὁ Σαῦλος;" }));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(r.getByText("ποῦ ὁ Σαῦλος;").lang).toBe("grc");
    expect(preview).toHaveBeenCalledTimes(2);
    for (const [url] of preview.mock.calls as unknown as [string][])
      expect(url).toMatch(/scripture\/ask\/preview$/);
    click("Cancel");
    expect(r.queryByText("ποῦ ὁ Σαῦλος;")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("stops automatic restarts on finish, accepts the final correction and reports the input limit", async () => {
  const { r, click } = await openPane();
  click("Speak your question");
  const first = Mic.current;
  act(() => {
    first.say("Is that");
    first.onend();
  });
  click("Finish speaking");
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(Mic.current).toBe(first);
  click("Speak your question");
  Mic.current.stop = () => {
    Mic.current.say("Saul or Paul");
    Mic.current.onend();
  };
  click("Finish speaking");
  expect((r.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
    "Is that Saul or Paul"
  );
  click("Speak your question");
  act(() => Mic.current.say("more ".repeat(500)));
  expect(r.getByRole("alert").textContent).toContain("2,000");
  expect((r.getByRole("textbox") as HTMLTextAreaElement).value).toHaveLength(
    2000
  );
});

it("submits once from Ask while listening, taking the final correction before speaking", async () => {
  const { r, click, ask, send, audio, close } = await openPane();
  click("Speak your question");
  const mic = Mic.current;
  mic.stop = vi.fn();
  act(() => mic.say("when was first Paul in the New"));
  click("Ask");
  click("Ask");
  expect(mic.stop).toHaveBeenCalledTimes(1);
  expect(ask).not.toHaveBeenCalled();
  act(() => {
    mic.say("when was first Paul in the New Testament");
    mic.onend();
    mic.onend();
    mic.say("late event");
  });
  expect(ask).toHaveBeenCalledTimes(1);
  const [url, init] = ask.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toMatch(/scripture\/ask$/);
  expect(JSON.parse(String(init.body)).question).toBe(
    "when was first Paul in the New Testament"
  );
  expect(r.getByText("when was first Paul in the New Testament")).toBeTruthy();
  send({ event: "answer", ok: true, answer: english, greekAnswer: reply });
  close();
  await r.findByText(english);
  await waitFor(() => expect(audio.speak).toHaveBeenCalledTimes(1));
});

it("submits the preserved text during a recognition restart without reopening the mic", async () => {
  const { click, ask, close } = await openPane();
  click("Speak your question");
  const first = Mic.current;
  act(() => {
    first.say("Where is Paul?");
    first.onend();
  });
  click("Ask");
  expect(ask).toHaveBeenCalledTimes(1);
  const args = ask.mock.calls[0] as unknown as [string, RequestInit];
  expect(JSON.parse(String(args[1].body)).question).toBe("Where is Paul?");
  close();
  await new Promise((resolve) => setTimeout(resolve, 210));
  expect(Mic.current).toBe(first);
});

it("cancels a pending voice submission without sending late words", async () => {
  const { click, ask, r } = await openPane();
  click("Speak your question");
  const mic = Mic.current;
  mic.stop = vi.fn();
  act(() => mic.say("provisional text"));
  click("Ask");
  click("Cancel");
  act(() => {
    mic.say("corrected");
    mic.onend();
  });
  expect(ask).not.toHaveBeenCalled();
  expect((r.getByRole("textbox") as HTMLTextAreaElement).value).toBe("");
});

it("sends the visible draft once if a stopped recognizer never ends", async () => {
  const { click, ask, close } = await openPane();
  vi.useFakeTimers();
  try {
    click("Speak your question");
    const mic = Mic.current;
    mic.stop = vi.fn();
    act(() => mic.say(text));
    click("Ask");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1600);
    });
    act(() => mic.onend());
    const submissions = (
      ask.mock.calls as unknown as [string, RequestInit][]
    ).filter(([url]) => url.endsWith("/scripture/ask"));
    expect(submissions).toHaveLength(1);
    expect(JSON.parse(String(submissions[0]![1].body)).question).toBe(text);
    close();
  } finally {
    vi.useRealTimers();
  }
});

const mark = {
  ...verse,
  stage: "read" as const,
  event: "verse" as const,
  verse: "Mark.5.41",
  label: "Mark 5:41",
  greek:
    "καὶ κρατήσας τῆς χειρὸς τοῦ παιδίου λέγει αὐτῇ Ταλιθὰ κούμ ὅ ἐστιν μεθερμηνευόμενον Τὸ Κοράσιον σοὶ λέγω ἔγειρε",
};

it("requires the matching released Aramaic phrase, edition, address, read and final passage", () => {
  const final = [mark.verse];
  expect(aramaicPhrases([mark], final)).toMatchObject([
    { words: "Ταλιθὰ κούμ", verse: mark.verse },
  ]);
  expect(aramaicPhrases([mark], [])).toEqual([]);
  for (const row of [
    { ...mark, stage: "scan" as const },
    { ...mark, edition: "other" },
    { ...mark, verse: "Acts.9.5" },
    { ...mark, greek: mark.greek.replace("κούμ", "λέγω") },
    { ...mark, greek: "Ταλιθὰ κούμ" },
  ])
    expect(aramaicPhrases([row], [row.verse])).toEqual([]);
});

it("speaks the final answer automatically after dictation on English-only devices", async () => {
  const { r, click, send, close, audio } = await openPane(["en-US"]);
  click("Speak your question");
  act(() => Mic.current.say(text));
  click("Ask");
  send({ event: "answer-ready", ok: true, answer: "Still being checked." });
  await r.findByText("Still being checked.");
  expect(audio.speak).not.toHaveBeenCalled();
  expect(r.queryByRole("button", { name: "Listen in English" })).toBeNull();
  send({ event: "answer", ok: true, answer: english, greekAnswer: reply });
  close();
  await waitFor(() => expect(audio.speak).toHaveBeenCalledTimes(1));
  expect(audio.speak.mock.calls[0]![0]).toMatchObject({
    text: english,
    lang: "en",
    voice: { lang: "en-US" },
  });
  click("Stop reading");
  click("Listen in English");
  expect(audio.speak).toHaveBeenCalledTimes(2);
  expect(r.getByRole("button", { name: "Listen in Greek" })).toBeTruthy();
});

it("remembers a language, switches the playing answer and honors Off on later dictation", async () => {
  const voices = ["el-GR", "grc", "en-GB"];
  const a = await openPane(voices);
  a.click("English");
  a.r.unmount();
  const b = await openPane(voices);
  expect(
    b.r.getByRole("button", { name: "English" }).getAttribute("aria-pressed")
  ).toBe("true");
  fireEvent.input(b.r.getByRole("textbox"), { target: { value: text } });
  b.click("Ask");
  b.send({ event: "answer", ok: true, answer: english, greekAnswer: reply });
  b.close();
  await waitFor(() => expect(b.audio.speak).toHaveBeenCalledTimes(1));
  expect(b.audio.speak.mock.calls[0]![0].text).toBe(english);
  b.click("Listen in Greek");
  expect(b.audio.speak.mock.calls[1]![0]).toMatchObject({
    text: reply,
    lang: "grc",
  });
  b.click("Off");
  expect(b.r.queryByRole("button", { name: "Stop reading" })).toBeNull();
  b.r.unmount();
  const c = await openPane(voices);
  c.click("Speak your question");
  act(() => Mic.current.say(text));
  c.click("Ask");
  c.send({ event: "answer", ok: true, answer: english, greekAnswer: reply });
  c.close();
  await c.r.findByRole("button", { name: "Listen in English" });
  expect(c.audio.speak).not.toHaveBeenCalled();
});

it.each(["Greek", "Aramaic"])(
  "uses the final English reading if the selected %s is missing",
  async (lang) => {
    const { r, click, send, close, audio } = await openPane(["el-GR", "en-US"]);
    click(lang);
    fireEvent.input(r.getByRole("textbox"), { target: { value: text } });
    click("Ask");
    send(mark);
    send({
      event: "answer",
      ok: true,
      answer: english,
      passages: ["Acts.9.5"],
    });
    close();
    await waitFor(() => expect(audio.speak).toHaveBeenCalledTimes(1));
    expect(audio.speak.mock.calls[0]![0]).toMatchObject({
      text: english,
      lang: "en",
    });
    expect(r.queryByRole("button", { name: "Hear Aramaic" })).toBeNull();
    expect(r.getByText(/reply voice uses English/)).toBeTruthy();
  }
);

it("does not read a gap aloud even when it includes an explanation", async () => {
  const { r, click, send, close, audio } = await openPane(["en-US"]);
  click("English");
  fireEvent.input(r.getByRole("textbox"), { target: { value: text } });
  click("Ask");
  send({
    event: "answer",
    ok: false,
    answer: "I couldn’t answer that from the passages I found.",
    reason: "no-verified-wording",
  });
  close();
  await r.findByText("I couldn’t answer that from the passages I found.");
  expect(r.queryByText(/evidence gap|no verified wording/i)).toBeNull();
  expect(audio.speak).not.toHaveBeenCalled();
  expect(r.queryByRole("button", { name: "Listen in English" })).toBeNull();
});
