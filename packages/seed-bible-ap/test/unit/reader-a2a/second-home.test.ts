// A PERSON WHOSE HOME IS AP1, another town's estate, at this workspace's own door (the real Worker app): who is let in,
// what they reach, and that nobody of one chain is ever taken for someone of another. And the Scripture agent's members'
// service, asked as them: what is sent, who signed it, and what never leaves here.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("agents", () => import("../../helpers/fakeAgentsSdk"));

import {
  callerAssertionDigest,
  parseSessionAuthorization,
  requestBodyHash,
} from "@agenticprimitives/a2a/standard";
import { recoverAddress, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import app from "../../../apps/reader-a2a/src/index";
import {
  invokersFor,
  NOT_HERE_YET,
  runPrincipal,
} from "../../../apps/reader-a2a/src/host";
import { OWN_TOOLS, TOOLS } from "../../../apps/reader-a2a/src/skills";
import {
  envFor,
  keyOf,
  personFromToken,
  readerFromToken,
} from "../../../apps/reader-a2a/src/session";
import { wireFor, type WireEnv } from "../../../apps/reader-a2a/src/wires";
import { hasWire } from "../../../apps/reader-a2a/src/routes/connect";
import { estateById, estateOfIssuer } from "../../../estate/faithnet";
import { fakeHomeJwks } from "../../helpers/fakeHomeJwks";
import { installFakeNetwork } from "../../helpers/fakeNetwork";
import {
  fakeWireDb,
  syntheticAskAsMeWire,
  TEST_ASK_KEY,
  TEST_READER_KEY,
} from "../../helpers/wires";

const AP1 = estateById("ap1")!;
const AP1_HOST = new URL(AP1.home).hostname;
const RUTH = privateKeyToAccount(TEST_READER_KEY).address.toLowerCase();
const APP = privateKeyToAccount(TEST_ASK_KEY).address;
const SCRIPTURE = "https://scripture.faithnet.io/api/a2a";
const both = { ESTATE_IDS: "faithnet,ap1" };
const home = fakeHomeJwks();
const ap1Home = fakeHomeJwks(AP1.home);

const ruthOnAp1 = (over: Record<string, unknown> = {}) =>
  ap1Home.issueIdToken({
    sub: RUTH,
    name: "Ruth",
    agentName: "ruth.me",
    chainId: AP1.chainId,
    ...over,
  });
const ruthInTown = (over: Record<string, unknown> = {}) =>
  home.issueIdToken({ sub: RUTH, name: "Town Ruth", ...over });

type Call = { url: string; raw: string; authorization: string | null };
function scripture(answer: (skill: string) => unknown) {
  const calls: Call[] = [];
  return {
    calls,
    skills: () =>
      calls.map(
        (c) =>
          JSON.parse(c.raw).params.message.parts[0].data as {
            skill: string;
            args: Record<string, unknown>;
          }
      ),
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const r = new Request(input, init);
      const raw = await r.text();
      calls.push({
        url: r.url,
        raw,
        authorization: r.headers.get("authorization"),
      });
      const j = JSON.parse(raw);
      const data = answer(j.params.message.parts[0].data.skill);
      return Response.json({
        jsonrpc: "2.0",
        id: j.id,
        result: {
          message: {
            messageId: "m",
            role: "ROLE_AGENT",
            parts: [{ data, mediaType: "application/json" }],
          },
        },
      });
    },
  };
}
function env(over: Record<string, unknown> = {}) {
  return {
    ...both,
    READER_ASK_PRIVATE_KEY: TEST_ASK_KEY,
    A2A_URL: "https://a2a.faithnet.io",
    DB: fakeWireDb(),
    ...over,
  };
}
const ctx = { waitUntil: () => undefined, passThroughOnException: () => {} };
const at = (
  path: string,
  token: string | null,
  e: Record<string, unknown>,
  body?: unknown,
  method = body === undefined ? "GET" : "POST"
) =>
  app.fetch(
    new Request(`https://seed-reader-a2a.faithnet.io${path}`, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    e as never,
    ctx as never
  );
const lines: string[] = [];

beforeEach(() => {
  lines.length = 0;
  for (const m of ["log", "warn", "error", "info", "debug"] as const)
    vi.spyOn(console, m).mockImplementation((...a: unknown[]) => {
      lines.push(
        a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")
      );
    });
  installFakeNetwork({
    "www.faithnet.me": home.app,
    [AP1_HOST]: ap1Home.app,
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("who AP1's Home may speak for", () => {
  it("names a person of AP1's own chain, with their estate and .me name", async () => {
    expect(await personFromToken(both, await ruthOnAp1())).toEqual({
      agent: RUTH,
      name: "Ruth",
      publicName: "ruth.me",
      estate: "ap1",
      via: "home",
    });
  });

  it("is nobody where AP1 is not served", async () => {
    const t = await ruthOnAp1();
    expect(await personFromToken({ ESTATE_IDS: "faithnet" }, t)).toBeNull();
    expect(await personFromToken({}, t)).toBeNull();
  });

  it("cannot name an account of another chain, or one with no chain", async () => {
    for (const chainId of [34348, 1, null])
      expect(
        await personFromToken(both, await ruthOnAp1({ chainId }))
      ).toBeNull();
    // nor may the town's Home name an account of AP1's
    expect(
      await personFromToken(both, await ruthInTown({ chainId: AP1.chainId }))
    ).toBeNull();
  });

  it("only that exact host is AP1's Home, and only for this app, and not after it lapses", async () => {
    for (const iss of [
      "https://agenticprimitives.net",
      "https://x.ap1.agenticprimitives.net",
      "https://ap1.agenticprimitives.net.evil.test",
      "https://other.agenticprimitives.net",
      "http://ap1.agenticprimitives.net",
      "https://ap1.agenticprimitives.net:8443",
      "https://name@ap1.agenticprimitives.net",
      "http://localhost:8888",
    ]) {
      expect(estateOfIssuer(both, iss)).toBeNull();
      expect(await personFromToken(both, await ruthOnAp1({ iss }))).toBeNull();
    }
    expect(
      await personFromToken(both, await ruthOnAp1({ aud: "other-app" }))
    ).toBeNull();
    expect(
      await personFromToken(
        both,
        await ruthOnAp1({ exp: Math.floor(Date.now() / 1000) - 600 })
      )
    ).toBeNull();
  });

  it("a name that is not a .me name is left out", async () => {
    const p = await personFromToken(
      both,
      await ruthOnAp1({ agentName: "Ruth <x>.me" })
    );
    expect(p?.publicName).toBeUndefined();
  });

  it("the town's readers are as they were, and an AP1 person is not one of them", async () => {
    expect(await readerFromToken(both, await ruthInTown())).toMatchObject({
      agent: RUTH,
      estate: "faithnet",
    });
    expect(await readerFromToken(both, await ruthOnAp1())).toBeNull();
  });
});

describe("the same address on two chains is two people", () => {
  it("in the runs, the wires and the caches", async () => {
    const ap1 = (await personFromToken(both, await ruthOnAp1()))!;
    const town = (await personFromToken(both, await ruthInTown()))!;
    expect(runPrincipal(town)).toBe(RUTH);
    expect(runPrincipal(ap1)).toMatch(/^0x[0-9a-f]{40}$/);
    expect(runPrincipal(ap1)).not.toBe(RUTH);
    const e = env() as never as WireEnv;
    expect(keyOf(envFor(e, town), RUTH)).toBe(RUTH);
    expect(keyOf(envFor(e, ap1), RUTH)).toBe(`ap1:${RUTH}`);
    expect(envFor(e, ap1)).toMatchObject({ A2A_URL: AP1.a2a });
  });

  it("keeps Scripture preview personal and refuses an AP1 wire aimed at another reader", async () => {
    const preview = vi.fn(async () => Response.json({ ok: true }));
    const e = env({ SCRIPTURE_PREVIEW: { fetch: preview } });
    const token = await ruthOnAp1();
    const response = await at("/scripture/ask/preview", token, e, {
      question: "John 3",
    });
    expect(response.status).toBe(200);
    expect(preview).toHaveBeenCalledOnce();
    const wire = await syntheticAskAsMeWire({
      reader: RUTH,
      askKey: APP,
      target: APP,
      enforcers: AP1.enforcers,
    });
    const refused = await at("/api/connect", token, e, { delegation: wire });
    expect(refused.status).toBe(400);
    expect(
      await hasWire(envFor(e as never as WireEnv, { estate: "ap1" }), RUTH)
    ).toBe(false);
  });

  it("a wire is kept for the estate it was made on, with that chain's enforcers, and only there", async () => {
    const e = env();
    const wire = await syntheticAskAsMeWire({
      reader: RUTH,
      askKey: APP,
      enforcers: AP1.enforcers,
    });
    const token = await ruthOnAp1();
    const kept = await at("/api/connect", token, e, { delegation: wire });
    expect(await kept.json()).toMatchObject({ ok: true });
    const we = e as never as WireEnv;
    expect(await hasWire(we, RUTH)).toBe(false);
    expect(await hasWire(envFor(we, { estate: "ap1" }), RUTH)).toBe(true);
    expect(await (await at("/me", token, e)).json()).toMatchObject({
      wire: true,
      reader: { estate: "ap1" },
    });
    expect(await (await at("/me", await ruthInTown(), e)).json()).toMatchObject(
      {
        wire: false,
        reader: { estate: "faithnet" },
      }
    );
    // the town's enforcers mean nothing on AP1's chain
    const townWire = await syntheticAskAsMeWire({ reader: RUTH, askKey: APP });
    const refused = await at("/api/connect", token, e, {
      delegation: townWire,
    });
    expect(refused.status).toBe(400);
    expect(
      (await at("/api/connect", token, e, undefined, "DELETE")).status
    ).toBe(200);
    expect(await wireFor(envFor(we, { estate: "ap1" }), RUTH)).toBeNull();
  });
});

describe("what a person of another town reaches", () => {
  const deps = {
    env: env() as never,
    hello: async () => ({ greeting: "", workspace: "" }),
  };
  it("their own Library goes to their own estate's agent, as the account they really are", async () => {
    const asked: Array<{ host: string; agent: string }> = [];
    const e = env() as never as WireEnv;
    const { keepWire } = await import("../../../apps/reader-a2a/src/wires");
    await keepWire(
      envFor(e, { estate: "ap1" }),
      RUTH,
      await syntheticAskAsMeWire({
        reader: RUTH,
        askKey: APP,
        enforcers: AP1.enforcers,
      })
    );
    const catcher = async (r: Request) => {
      asked.push({
        host: new URL(r.url).hostname,
        agent: String(
          parseSessionAuthorization(r.headers.get("authorization") ?? undefined)
            ?.agent
        ).toLowerCase(),
      });
      return Response.json({
        ok: true,
        runRef: "r",
        reply: {
          kind: "answer",
          results: [
            { toolId: "library.file.list", result: { entries: [], count: 0 } },
          ],
          result: { entries: [] },
        },
      });
    };
    installFakeNetwork({
      [new URL(AP1.a2a).hostname]: catcher,
      "a2a.faithnet.io": catcher,
    });
    const person = (await personFromToken(both, await ruthOnAp1()))!;
    const tools = invokersFor(
      { ...deps, env: e as never },
      {
        agent: runPrincipal(person),
        credential: { kind: "home-session", token: "t" },
      } as never,
      person
    );
    await tools["seed.bucket.read"]!(
      "seed.bucket.read",
      { collection: "highlights", chapterRef: "JHN.3", chapter: "JHN.3" },
      { operationId: "o" } as never
    ).catch(() => undefined);
    expect(asked.length).toBeGreaterThan(0);
    expect(
      asked.every(
        (a) => a.host === new URL(AP1.a2a).hostname && a.agent === RUTH
      )
    ).toBe(true);
  });

  it("everything that addresses other people is refused in words, before anything is asked", async () => {
    const person = (await personFromToken(both, await ruthOnAp1()))!;
    const tools = invokersFor(
      deps,
      { agent: runPrincipal(person) } as never,
      person
    );
    const open = TOOLS.map((t) => t.id).filter((id) => OWN_TOOLS.has(id));
    expect(open.sort()).toEqual([
      "seed.annotation.put",
      "seed.bookmark.put",
      "seed.bucket.list",
      "seed.bucket.merge",
      "seed.bucket.read",
      "seed.church.describe",
      "seed.church.directory",
      "seed.hello",
      "seed.highlight.put",
      "seed.work.list",
      "seed.work.read",
      "seed.work.save",
      "seed.workspace.discover",
      "seed.workspace.preview",
    ]);
    for (const t of TOOLS.filter((x) => !OWN_TOOLS.has(x.id)))
      await expect(
        tools[t.id]!(t.id, {}, { operationId: "o" } as never),
        t.id
      ).rejects.toThrow(NOT_HERE_YET);
  });

  it("the town's friends, presence and calls say it is not for them", async () => {
    const token = await ruthOnAp1();
    for (const [path, body] of [
      ["/api/presence/beat", {}],
      ["/api/friends/invites", undefined],
      ["/api/findable", undefined],
      ["/api/session/11111111-2222-3333-4444-555555555555/huddle/state", {}],
    ] as const) {
      const r = await at(path, token, env(), body);
      expect([
        path,
        r.status,
        ((await r.json()) as { code?: string }).code,
      ]).toEqual([path, 403, "town_only"]);
    }
  });
});

describe("the Scripture agent's members' service", () => {
  const waiting = { ok: true, access: "a1", state: "waiting" };

  it("asks once, for the person the token names, signed by this workspace over the exact body", async () => {
    const s = scripture(() => waiting);
    const token = await ruthOnAp1();
    const r = await at(
      "/api/scripture-members/ask",
      token,
      env({ SCRIPTURE: s }),
      {
        person: "0x" + "99".repeat(20),
        name: "someone-else.me",
      }
    );
    expect([r.status, await r.json()]).toEqual([200, waiting]);
    expect(s.calls).toHaveLength(1);
    expect(s.skills()[0]).toEqual({
      skill: "request-member-access",
      args: { name: "ruth.me", person: RUTH },
    });
    const { raw, url, authorization } = s.calls[0]!;
    expect(url).toBe(SCRIPTURE);
    const said = parseSessionAuthorization(authorization ?? undefined)!;
    expect(said).toMatchObject({
      agent: APP,
      method: "SendMessage",
      bodyHash: requestBodyHash(raw),
      audience: "https://scripture.faithnet.io",
    });
    expect(
      await recoverAddress({
        hash: callerAssertionDigest(said),
        signature: said.signature as Hex,
      })
    ).toBe(APP);
    // the sign-in was made for this app: it is not handed on
    expect(raw + authorization).not.toContain(token);
  });

  it("carries the look and the comparison, always as the person, and passes each answer on", async () => {
    const answers: Record<string, unknown> = {
      "member-access-status": {
        ok: true,
        access: "a1",
        state: "open",
        until: "2026-12-27T12:15:00Z",
      },
      "compare-editions": {
        ok: true,
        reference: "John 3:16",
        readings: [{ edition: "bsb", text: "…" }],
      },
    };
    const s = scripture((k) => answers[k]);
    const e = env({ SCRIPTURE: s });
    const token = await ruthOnAp1();
    const look = await at("/api/scripture-members?access=a1", token, e);
    expect(await look.json()).toEqual(answers["member-access-status"]);
    const cmp = await at("/api/scripture-members/compare", token, e, {
      access: "a1",
      reference: "JHN.3.16",
      person: "0x" + "99".repeat(20),
    });
    expect(await cmp.json()).toEqual(answers["compare-editions"]);
    expect(s.skills().map((x) => x.args)).toEqual([
      { access: "a1", person: RUTH },
      { access: "a1", reference: "JHN.3.16", person: RUTH },
    ]);
  });

  it("a refusal stays a refusal", async () => {
    for (const [code, status] of [
      ["not_open", 403],
      ["too_many", 429],
      ["not_found", 404],
      ["something_new", 502],
    ] as const) {
      const s = scripture(() => ({ ok: false, code, error: "no" }));
      const r = await at(
        "/api/scripture-members/compare",
        await ruthOnAp1(),
        env({ SCRIPTURE: s }),
        { access: "a1", reference: "JHN.3.16" }
      );
      expect([
        code,
        r.status,
        ((await r.json()) as { ok: boolean }).ok,
      ]).toEqual([code, status, false]);
    }
  });

  it("asks nothing for nobody, a town reader, or a person whose Home named no .me name", async () => {
    const s = scripture(() => waiting);
    const e = env({ SCRIPTURE: s });
    const code = async (token: string | null) => {
      const r = await at("/api/scripture-members/ask", token, e, {});
      return [r.status, ((await r.json()) as { code?: string }).code];
    };
    expect(await code(null)).toEqual([401, "signed_out"]);
    expect(await code("not-a-token")).toEqual([401, "signed_out"]);
    expect(await code(await ruthInTown({ agentName: "ruth.me" }))).toEqual([
      403,
      "not_for_this_home",
    ]);
    expect(await code(await ruthOnAp1({ agentName: undefined }))).toEqual([
      409,
      "no_name",
    ]);
    expect(s.calls).toHaveLength(0);
  });

  it("an unreachable Scripture agent is asked once and said so; a workspace with no key asks nothing", async () => {
    let tries = 0;
    const down = {
      fetch: async () => {
        tries++;
        throw new Error("down");
      },
    };
    const token = await ruthOnAp1();
    const r = await at(
      "/api/scripture-members/ask",
      token,
      env({ SCRIPTURE: down }),
      {}
    );
    expect([r.status, tries]).toEqual([502, 1]);
    const s = scripture(() => waiting);
    const none = await at(
      "/api/scripture-members/ask",
      token,
      env({ SCRIPTURE: s, READER_ASK_PRIVATE_KEY: undefined }),
      {}
    );
    expect([none.status, s.calls.length]).toEqual([503, 0]);
  });

  it("logs no token, name or address", async () => {
    const token = await ruthOnAp1();
    const e = env({
      SCRIPTURE: scripture(() => ({
        ok: false,
        code: "agent_unreached",
        error: "x",
      })),
    });
    await at("/api/scripture-members/ask", token, e, {});
    await at("/me", token, e);
    const out = lines.join("\n").toLowerCase();
    for (const secret of [token.toLowerCase(), RUTH, "ruth.me", TEST_ASK_KEY])
      expect(out).not.toContain(secret);
  });
});
