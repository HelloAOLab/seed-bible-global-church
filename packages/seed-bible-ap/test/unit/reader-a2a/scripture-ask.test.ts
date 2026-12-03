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

it("resumes a completed reply and its citations only for the reader who received it", async () => {
  const requests: any[] = [];
  const env = {
    A2A_INTERNAL_MARKER: "unit-test-workspace-secret",
    SCRIPTURE: {
      fetch: async (_: RequestInfo | URL, init?: RequestInit) => {
        requests.push(JSON.parse(String(init?.body)));
        return new Response(
          JSON.stringify({
            event: "answer",
            ok: true,
            answer: "Two names.",
            passages: ["Matt.10.5"],
            conversationPassages: ["Matt.10.2", "Matt.10.4"],
          }) + "\n",
          { headers: { "content-type": "application/x-ndjson" } }
        );
      },
    },
  };
  const a = {
    agent: "0x0000000000000000000000000000000000000001",
    name: "A",
    estate: "faithnet",
    via: "home",
  } as const;
  const b = {
    ...a,
    agent: "0x0000000000000000000000000000000000000002",
  } as const;
  const call = async (reader: typeof a | typeof b, receipts: string[] = []) => {
    const res = await streamScriptureAsk(
      env,
      { question: "Who?", receipts },
      undefined,
      reader
    );
    return JSON.parse(await res.text());
  };
  const { continuation } = await call(a);
  await call(a, [continuation]);
  expect(requests[1].context.history).toMatchObject([
    { role: "user", text: "Who?" },
    { role: "agent", text: "Two names.", passages: ["Matt.10.2", "Matt.10.4"] },
  ]);
  expect(JSON.stringify(requests[1])).not.toContain(a.agent);
  await call(b, [continuation]);
  expect(requests[2].context.history).toEqual([]);
  await call(a, ["bad." + continuation]);
  expect(requests[3].context.history).toEqual([]);
});

it("forwards the reader's orchestration choice and diagnostics request, and only the service's own setting names", async () => {
  const bodies: any[] = [];
  const env = {
    SCRIPTURE: {
      fetch: async (_: RequestInfo | URL, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body)));
        return new Response(
          '{"event":"answer","ok":true,"answer":"done","diagnostics":{"schema":"ask-run-diagnostics/1"}}\n',
          {
            headers: { "content-type": "application/x-ndjson" },
          }
        );
      },
    },
  };
  const res = await streamScriptureAsk(env, {
    question: "Who baptized?",
    orchestration: "plan+tools",
    diagnostics: true,
  });
  expect(bodies[0]).toEqual({
    question: "Who baptized?",
    mode: "writings",
    context: { history: [], answerLocale: "en", orchestration: "plan+tools" },
    diagnostics: true,
  });
  expect(await res.text()).toContain(
    '"diagnostics":{"schema":"ask-run-diagnostics/1"}'
  );
  await streamScriptureAsk(env, {
    question: "Who baptized?",
    orchestration: "everything",
    diagnostics: "yes",
  });
  expect(bodies[1]).toEqual({
    question: "Who baptized?",
    mode: "writings",
    context: { history: [], answerLocale: "en" },
  });
});
