import { expect, it, vi } from "vitest";
import { streamScriptureAsk } from "../../../apps/reader-a2a/src/routes/scripture-ask";
import {
  askEventPatch,
  askPhase,
  readAskStream,
  type AskEvent,
  type AskTurn,
} from "../../../apps/reader-web/src/components/reader/scripture-ask-stream";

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
  const applicationFocus = {
    wording: "Who",
    prompt: "Which concern should we explore?",
    options: [
      { reply: "I want to give.", term: "δίδωμι" },
      { reply: "I want to pray.", term: "προσευχή" },
    ],
  };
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
            applicationFocus,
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
    {
      role: "agent",
      text: "Two names.",
      applicationFocus,
      passages: ["Matt.10.2", "Matt.10.4"],
    },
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

const fixture: [string, string, string, string] = [
  '{"event":"intent","intent":{"aspects":[],"mentions":[],"references":[],"scope":"bible","requires":[],"ontologyClasses":[]}}',
  '{"event":"answer-ready","ok":true,"answer":"Simon of Cyrene.","status":"answered","passages":["Mark.15.21"]}',
  '{"event":"stage","stage":"recording"}',
  '{"event":"answer","ok":true,"answer":"Simon of Cyrene.","status":"answered","passages":["Mark.15.21"],"diagnostics":{"schema":"ask-run-diagnostics/1"}}',
];

it("passes the early answer through reader-a2a as it arrives, before the upstream stream ends", async () => {
  let push!: (line: string) => void;
  let end!: () => void;
  const upstream = new ReadableStream<Uint8Array>({
    start(c) {
      push = (line) => c.enqueue(new TextEncoder().encode(line + "\n"));
      end = () => c.close();
    },
  });
  const res = await streamScriptureAsk(
    {
      A2A_INTERNAL_MARKER: "unit-test-workspace-secret",
      SCRIPTURE: {
        fetch: async () =>
          new Response(upstream, {
            headers: { "content-type": "application/x-ndjson" },
          }),
      },
    },
    { question: "Who carried the cross?" },
    undefined,
    {
      agent: "0x0000000000000000000000000000000000000001",
      name: "A",
      estate: "faithnet",
      via: "home",
    } as const
  );
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  push(fixture[0]);
  push(fixture[1]);
  let text = "";
  while (!text.includes("answer-ready"))
    text += decoder.decode((await reader.read()).value, { stream: true });
  // the final answer has not been sent yet: the early one arrived on its own
  expect(text).not.toContain('"event":"answer",');
  push(fixture[3]);
  end();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
  }
  const last = JSON.parse(text.trim().split("\n").at(-1)!);
  expect(last.event).toBe("answer");
  expect(typeof last.continuation).toBe("string");
});

it("shows the early text at once, then the final event's passages and diagnostics, and the final text wins", async () => {
  const events: AskEvent[] = [];
  await readAskStream(new Response(fixture.join("\n") + "\n").body!, (e) =>
    events.push(e)
  );
  expect(events.map((e) => e.event)).toEqual([
    "intent",
    "answer-ready",
    "answer",
  ]);
  let turn: AskTurn = { question: "Who carried the cross?", startedAt: 0 };
  const seen: AskTurn[] = [];
  const at = (i: number) => seen[i]!;
  for (const e of events) {
    turn = { ...turn, ...askEventPatch(e, 5000) };
    seen.push(turn);
  }
  expect(askPhase(at(0))).toBe("reading");
  expect(at(1)).toMatchObject({ answer: "Simon of Cyrene.", readyAt: 5000 });
  expect(at(1).passages).toBeUndefined();
  expect(askPhase(at(1))).toBe("finishing");
  expect(at(2)).toMatchObject({
    answer: "Simon of Cyrene.",
    passages: ["Mark.15.21"],
    diagnostics: { schema: "ask-run-diagnostics/1" },
  });
  // a differing final text replaces the early one; a failed final removes it
  const early = { question: "q", ...askEventPatch(events[1]!) };
  expect(
    askEventPatch({ event: "answer", ok: true, answer: "Revised." }).answer
  ).toBe("Revised.");
  const failed = {
    ...early,
    ...askEventPatch({ event: "answer", ok: false, answer: "Not recorded." }),
  };
  expect(failed.answer).toBeUndefined();
  expect(failed.error).toBe("Not recorded.");
  // an early gap is not shown as an answer
  expect(
    askEventPatch({ event: "answer-ready", ok: false, answer: "gap" })
  ).toEqual({});
});

it("tolerates an older stream without the early event", async () => {
  const events: AskEvent[] = [];
  await readAskStream(
    new Response([fixture[0], fixture[3]].join("\n")).body!,
    (e) => events.push(e)
  );
  expect(events.map((e) => e.event)).toEqual(["intent", "answer"]);
  expect(askPhase({ question: "q" })).toBe("interpreting");
});

it("retains the current run's orchestration receipt and ID for a gap without copying the continuation into diagnostics", () => {
  const receipt = {
    research: {
      stop: "submitted",
      calls: [{ name: "submit_research", input: { open: [] } }],
    },
  };
  const turn = askEventPatch({
    event: "answer",
    ok: false,
    status: "gap",
    reason: "no-established-locus",
    answer: "Gap",
    diagnostics: { schema: "ask-run-diagnostics/1" },
    orchestration: receipt,
    runRef: "run-troas",
    continuation: "private-token",
  });
  expect(turn.diagnostics).toEqual({
    schema: "ask-run-diagnostics/1",
    receipt,
    runRef: "run-troas",
  });
});
