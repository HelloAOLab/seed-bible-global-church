// THE SCRIPTURE AGENT'S MEMBERS' SKILLS, asked for a person signed in here (verifiable-content-demo
// `packages/member-access`; agenticprimitives spec 467). This workspace only says which person is signed in with it,
// signing each call with its asking key, which the Scripture agent has registered. The Scripture agent then asks THAT
// person's own agent for their two credentials, the person decides at their Home, and the answer goes straight back to
// the Scripture agent: no credential, and no presentation, ever passes through here. Their sign-in token and the
// permission they gave this workspace are not sent either; both were made for someone else.
import {
  callerAssertionDigest,
  createStandardA2aClient,
  requestBodyHash,
  sessionAuthorizationHeader,
} from "@agenticprimitives/a2a/standard";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import type { BibleEnv } from "../routes/bible";
import type { Reader } from "../session";
import { WireRefusal } from "../wires";

export type MembersEnv = BibleEnv & { READER_ASK_PRIVATE_KEY?: string };
export type MemberSkill =
  | "request-member-access"
  | "member-access-status"
  | "compare-editions";

const DEFAULT_ENDPOINT = "https://scripture.faithnet.io/api/a2a";
/** Asking includes the Scripture agent reaching the person's agent. Asked ONCE: a second try could ask the person twice. */
const TIMEOUT_MS = 30_000;

export async function askMembers(
  env: MembersEnv,
  person: Pick<Reader, "agent">,
  skill: MemberSkill,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  if (!env.READER_ASK_PRIVATE_KEY)
    throw new WireRefusal(503, "this workspace holds no asking key");
  const app = privateKeyToAccount(env.READER_ASK_PRIVATE_KEY as Hex);
  const endpoint = env.SCRIPTURE_A2A_URL ?? DEFAULT_ENDPOINT;
  const send = env.SCRIPTURE ?? {
    fetch: (u: RequestInfo | URL, i?: RequestInit) => fetch(u, i),
  };
  const client = createStandardA2aClient({
    endpoint,
    fetch: ((u, i) =>
      send.fetch(u, {
        ...i,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })) as typeof fetch,
    signRequest: async (raw, method) => {
      const said = {
        agent: app.address,
        method,
        bodyHash: requestBodyHash(raw),
        issuedAt: Math.floor(Date.now() / 1000),
        audience: new URL(endpoint).origin,
      };
      return {
        authorization: sessionAuthorizationHeader({
          ...said,
          signature: await app.sign({ hash: callerAssertionDigest(said) }),
        }),
      };
    },
  });
  let out: Awaited<ReturnType<typeof client.sendMessage>>;
  try {
    // The person is whoever the token said, last: nothing the page sent can name another.
    out = await client.sendMessage([
      {
        data: { skill, args: { ...args, person: person.agent } },
        mediaType: "application/json",
      },
    ]);
  } catch {
    throw new WireRefusal(502, "the Scripture agent could not be reached");
  }
  const data = out.message?.parts?.find((p) => p.data !== undefined)?.data;
  if (!data || typeof data !== "object")
    throw new WireRefusal(502, "the Scripture agent gave no answer");
  return data as Record<string, unknown>;
}
