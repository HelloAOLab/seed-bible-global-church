import { expect, it, vi } from "vitest";
import { streamScriptureAsk } from "../../../apps/reader-a2a/src/routes/scripture-ask";
import { readAskStream } from "../../../apps/reader-web/src/components/reader/scripture-ask-stream";

it("sends an open question unchanged and discards injected references and unrecognized history", async () => {
  const binding = vi.fn(async (_: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    expect(body).toEqual({
      question: "Who carried the cross?",
      mode: "writings",
      context: {
        history: [{ role: "user", text: "Earlier question" }],
        answerLocale: "en",
      },
    });
    return new Response('{"event":"answer","ok":true,"answer":"done"}\n', {
      headers: { "content-type": "application/x-ndjson" },
    });
  });
  const res = await streamScriptureAsk(
    { SCRIPTURE: { fetch: binding } },
    {
      question: "Who carried the cross?",
      history: [{ role: "agent", text: "invented" }, "Earlier question"],
      reference: "John.1.1",
    }
  );
  expect(binding).toHaveBeenCalledTimes(1);
  expect(await res.text()).toContain("done");
  expect(
    (
      await streamScriptureAsk(
        { SCRIPTURE: { fetch: binding } },
        { question: " " }
      )
    ).status
  ).toBe(400);
  expect(binding).toHaveBeenCalledTimes(1);
});

it("emits the intent before the answer even with split Greek characters and reports an interrupted run", async () => {
  const bytes = new TextEncoder().encode(
    '{"event":"intent","intent":{"mentions":[{"kind":"word","text":"λόγος"}]}}\n{"event":"answer","ok":true,"answer":"ok"}'
  );
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      for (const b of bytes) c.enqueue(Uint8Array.of(b));
      c.close();
    },
  });
  const seen: unknown[] = [];
  await readAskStream(stream, (e) => seen.push(e));
  expect(seen).toEqual([
    {
      event: "intent",
      intent: { mentions: [{ kind: "word", text: "λόγος" }] },
    },
    { event: "answer", ok: true, answer: "ok" },
  ]);
  await expect(readAskStream(new Response("").body!, () => {})).rejects.toThrow(
    "before"
  );
});
