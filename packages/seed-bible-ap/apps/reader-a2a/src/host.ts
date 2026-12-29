// THE READER AGENT RUNS THE HARNESS — the same `@agenticprimitives/service-host` shape as the Scripture Agent in
// verifiable-content-demo (`apps/demo-bible-a2a/src/host.ts`), cut down to one skill. Every ask that reaches it —
// a stranger's, a signed-in reader's — is ONE harness run on the agent's own Durable Object: planned (one skill),
// invoked (hello, through reader-mcp), recorded, with a run reference. The host makes the hello accountable;
// the skill itself is as small as a skill gets.

import {
  createServiceHost,
  defaultSay,
  type ServiceHost,
  type AdmittedPrincipal,
} from "@agenticprimitives/service-host";
import {
  HarnessRunDO,
  durableObjectRunStore,
} from "@agenticprimitives/service-host/cloudflare";
import type {
  ToolSpec,
  ToolInvoker,
  Planner,
} from "@agenticprimitives/orchestration";
import type { Address } from "@agenticprimitives/types";
import { keccak256, toBytes } from "viem";
import { estateById } from "../../../estate/faithnet";
import {
  OWN_TOOLS,
  TOOLS,
  HELLO_TOOL,
  invokers,
  type SkillDeps,
} from "./skills";
import { envFor, type Reader } from "./session";
import { WireRefusal } from "./wires";
import type { VaultEnv } from "./skills/vault";
import type { PlatformEnv } from "./clients/platform";
export { HELLO_TOOL };

export function readerAgentCard(origin: string): Record<string, unknown> {
  return {
    name: "Seed Bible Reader",
    version: "0.0.1",
    description:
      "The Seed Bible reader workspace agent on the faithnet estate — hello world today; passages, notes and the reader's own records next.",
    provider: { organization: "Seed Bible", url: origin },
    capabilities: {
      streaming: false,
      pushNotifications: false,
      extensions: [],
    },
    defaultInputModes: ["application/json", "text/plain"],
    defaultOutputModes: ["application/json", "text/plain"],
    skills: [
      {
        id: HELLO_TOOL.id,
        name: "Hello, reader",
        description: HELLO_TOOL.description,
        tags: ["hello-world", "reader"],
        examples: ["hello", "say hello to Ruth"],
      },
    ],
  };
}

export interface ReaderHostDeps {
  /** The workspace's wires and asking key: what the act tools use to ask the reader's agent as them. */
  env: VaultEnv & PlatformEnv;
  agentSa: Address;
  origin: string;
  internalHeaders: () => Record<string, string>;
  runs: DurableObjectNamespace;
  /** A Home session bearer → the person, of any estate served here, or null (session.ts `personFromToken`). */
  bearer: (token: string) => Promise<Reader | null>;
  /** The hello itself — reader-mcp's `hello` tool. */
  hello: (
    name: string | undefined
  ) => Promise<{ greeting: string; workspace: string }>;
  waitUntil?: (p: Promise<unknown>) => void;
  log?: (line: string) => void;
}

/** ONE SKILL, SO ONE PLAN: whatever was asked is the hello step. Deterministic, so a reviewer can reproduce it. */
export function singleSkillPlanner(): Planner {
  return {
    async plan(input) {
      return {
        steps: [
          { id: "s1", toolId: HELLO_TOOL.id, args: { ask: input.intent.goal } },
        ],
      };
    },
  };
}

/**
 * WHO THE RUN STORE FILES A RUN UNDER. The host names an asker by an address alone, and it decides who may read a run
 * back by that address. An address is a person on one chain only, so a person of another chain is filed under a value
 * derived from their estate AND their address: nobody's account, and never equal to a town person's.
 */
export function runPrincipal(p: Pick<Reader, "agent" | "estate">): Address {
  return estateById(p.estate)?.reach === "all"
    ? p.agent
    : (`0x${keccak256(toBytes(`reader-run:${p.estate}:${p.agent.toLowerCase()}`)).slice(-40)}` as Address);
}

/** The skills' tools for one asker: a town person's, all of them; another estate's person's, their own things only, at
 *  their own estate's agent, as the account they really are. */
export function invokersFor(
  deps: SkillDeps,
  asker: AdmittedPrincipal,
  person: Reader | undefined
): Record<string, ToolInvoker> {
  if (!person || estateById(person.estate)?.reach === "all")
    return invokers(deps, asker);
  const all = invokers(
    { ...deps, env: envFor(deps.env, person) },
    { ...asker, agent: person.agent }
  );
  return Object.fromEntries(
    Object.entries(all).map(([id, run]) => [
      id,
      OWN_TOOLS.has(id)
        ? run
        : async () => {
            throw new WireRefusal(403, NOT_HERE_YET);
          },
    ])
  );
}
export const NOT_HERE_YET =
  "This is not available yet for people whose Home is in another town. Reading, your own marks and the companion are.";

export function createReaderHost(deps: ReaderHostDeps): ServiceHost {
  const runStore = durableObjectRunStore(deps.runs, deps.internalHeaders);
  // The bearer port answers only an address; the name rides beside it for the greeting.
  const people = new Map<string, Reader>();
  return createServiceHost({
    agent: deps.agentSa,
    origin: deps.origin,
    card: readerAgentCard(deps.origin),
    playbook: () => null,
    // Every act here is this host's own code with an invoker beside it: one without an adapter is a mistake, so refuse.
    missingAdapter: "refuse",
    tools: TOOLS,
    invokers: ({ asker }) => {
      const person = asker.agent
        ? people.get(asker.agent.toLowerCase())
        : undefined;
      return invokersFor(
        {
          env: deps.env,
          hello: deps.hello,
          askerName: person?.name,
          ...(deps.waitUntil ? { defer: deps.waitUntil } : {}),
        } satisfies SkillDeps,
        asker,
        person
      );
    },
    planner: singleSkillPlanner(),
    runStore,
    admission: {
      public: true,
      bearer: async (token) => {
        const r = await deps.bearer(token);
        if (!r) return null;
        const agent = runPrincipal(r);
        people.set(agent.toLowerCase(), r);
        return { agent };
      },
    },
    turn: { say: (result) => defaultSay(result), maxSteps: 1, maxReplans: 0 },
    ...(deps.waitUntil ? { waitUntil: deps.waitUntil } : {}),
    ...(deps.log ? { log: deps.log } : {}),
  });
}

/** The agent's own run object: checkpoints, progress, records. Bound as `RUNS` in wrangler.toml. */
export class ReaderRunDO extends HarnessRunDO<{
  A2A_INTERNAL_MARKER?: string;
}> {
  protected isInternalCall(request: Request): boolean {
    const marker = (this.env.A2A_INTERNAL_MARKER ?? "").trim();
    return !!marker && request.headers.get("x-ap-internal") === marker;
  }
}
