// The members' service from the reader's page: one ask per press, a look only while it waits, every ending shown as
// itself, and nothing carried from one person to the next.
import { describe, expect, it } from "vitest";
import { createScriptureMembers } from "../../../apps/reader-web/src/state/library/scriptureMembers";

function service(replies: unknown[]) {
  const calls: string[] = [];
  let token: string | null = "t";
  let clock = 0;
  const m = createScriptureMembers({
    base: "https://ws.test",
    bearer: () => token,
    now: () => clock,
    wait: async (ms) => {
      clock += ms;
    },
    fetchImpl: (async (u: string, init?: RequestInit) => {
      calls.push(
        `${init?.method} ${u.replace("https://ws.test/api/scripture-members", "")}`
      );
      const r = replies.length > 1 ? replies.shift() : replies[0];
      if (r instanceof Error) throw r;
      return Response.json(r);
    }) as never,
  });
  return { m, calls, signOut: () => (token = null) };
}
const waiting = { ok: true, access: "a1", state: "waiting" };
const open = {
  ok: true,
  access: "a1",
  state: "open",
  until: "2026-12-27T12:15:00Z",
};

describe("the Scripture agent's members' service, in the page", () => {
  it("waits for the person's answer, through a missed look, then opens and compares", async () => {
    const readings = [
      { edition: "bsb", text: "For God so loved" },
      { edition: "kjv", text: "For God so loved" },
    ];
    const { m, calls } = service([
      waiting,
      waiting,
      new Error("net"),
      open,
      { ok: true, reference: "John 3:16", readings },
    ]);
    await m.ask();
    expect(m.state.value).toBe("open");
    expect(calls).toEqual([
      "POST /ask",
      "GET ?access=a1",
      "GET ?access=a1",
      "GET ?access=a1",
    ]);
    await m.compare("JHN.3.16");
    expect(m.comparison.value).toEqual({ reference: "John 3:16", readings });
  });

  it.each(["declined", "refused", "ended"])(
    "shows %s, and does not ask again by itself",
    async (state) => {
      const { m, calls } = service([
        waiting,
        { ok: true, access: "a1", state },
      ]);
      await m.ask();
      expect(m.state.value).toBe(state);
      expect(calls.filter((c) => c === "POST /ask")).toHaveLength(1);
      await m.compare("JHN.3.16");
      expect(calls).toHaveLength(2);
    }
  );

  it("an ask that fails is a failure, asked once", async () => {
    const { m, calls } = service([
      { ok: false, code: "too_many", error: "Try later." },
    ]);
    await m.ask();
    expect([m.state.value, m.error.value, calls.length]).toEqual([
      "failed",
      "Try later.",
      1,
    ]);
  });

  it("an answer nobody gives stops being waited for", async () => {
    const { m, calls } = service([waiting]);
    await m.ask();
    expect(m.state.value).toBe("ended");
    expect(calls.length).toBeLessThan(230);
  });

  it("closed by the Scripture agent is closed here", async () => {
    const { m } = service([
      open,
      { ok: false, code: "not_open", error: "closed" },
    ]);
    await m.ask();
    await m.compare("JHN.3.16");
    expect([m.state.value, m.comparison.value]).toEqual(["ended", null]);
  });

  it("someone else signing in drops what is still on its way", async () => {
    let answer!: (r: Response) => void;
    const m = createScriptureMembers({
      base: "",
      bearer: () => "t",
      fetchImpl: (() => new Promise<Response>((r) => (answer = r))) as never,
    });
    const asked = m.ask();
    m.reset();
    answer(Response.json(open));
    await asked;
    expect(m.state.value).toBe("idle");
    const s = service([open]);
    s.signOut();
    await s.m.ask();
    expect([s.m.state.value, s.calls.length]).toEqual(["failed", 0]);
  });
});
