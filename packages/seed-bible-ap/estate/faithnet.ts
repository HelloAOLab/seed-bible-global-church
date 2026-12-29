// THE TOWN AND THE ESTATE this reader triad is configured for.
//
// A town is one chain and the services every estate on it shares (ap-town `towns/faithchain/town.yaml`);
// an estate is one Home and the people under it. The rows below are public facts copied from that file and
// from `estate/faithchain.json` (the contract deployment). Nothing here grants anything: which estates a
// deployment SERVES is `ESTATE_IDS` on the worker, and a reader's id_token is accepted only from a served
// estate's Home. Pattern: verifiable-content-demo `apps/demo-bible-a2a/src/estates.ts`.

import deployment from "./faithchain.json";

export const TOWN = {
  id: "faithchain",
  label: "faithnet.town",
  chainId: 34348,
  /** The public read relay (no per-app token); the town's gateway at rpc.faithnet.io needs one. */
  rpcUrl: "https://a2a.faithnet.io/rpc",
  namingService: "https://names.faithnet.io",
  portal: "https://faithnet.town",
  contracts: {
    entryPoint: deployment.entryPoint,
    agentAccountFactory: deployment.agentAccountFactory,
    delegationManager: deployment.delegationManager,
    universalSignatureValidator: deployment.universalSignatureValidator,
    agentNameRegistry: deployment.agentNameRegistry,
    agentNameResolver: deployment.agentNameResolver,
    agentProfileResolver: deployment.agentProfileResolver,
    enforcers: {
      timestamp: deployment.timestampEnforcer,
      allowedMethods: deployment.allowedMethodsEnforcer,
      allowedTargets: deployment.allowedTargetsEnforcer,
    },
    /** The `.me` root every person's name is claimed under. */
    meSubregistry: deployment.permissionlessSubregistries.me,
  },
} as const;

export type EstateId = "faithnet" | "ap1";

export interface Estate {
  id: EstateId;
  label: string;
  /** The Home that issues this estate's readers' id_tokens. */
  home: string;
  homeHost: string;
  /** An established member's token is issued by their own Home subdomain under this zone. Absent: the one Home host
   *  issues every token, and nothing beside it does. */
  homeZone?: string;
  /** The chain this estate's people have their accounts on, and that chain's enforcers for an ask-as-me wire. An
   *  account address means a person only together with this chain. */
  chainId: number;
  enforcers: typeof TOWN.contracts.enforcers;
  /** What this estate's people can use here. "all" is the town this reader lives in. "own" is what concerns only the
   *  person: reading, their own Library, the companion. Rooms, friends and publishing address people by a town account,
   *  so they stay shut to a person of another chain. */
  reach: "all" | "own";
  /** Whether the Scripture agent knows whom to trust for this estate's member credentials. */
  memberAccess?: boolean;
  /** The estate's agent runtime (every person's agent answers here) and its vault MCP. */
  a2a: string;
  vaultMcp: string;
  homeMcp: string;
  edge: string;
}

export const ALL_ESTATES: readonly Estate[] = [
  {
    id: "faithnet",
    label: "Faithnet",
    home: "https://www.faithnet.me",
    homeHost: "www.faithnet.me",
    homeZone: "faithnet.me",
    chainId: TOWN.chainId,
    enforcers: TOWN.contracts.enforcers,
    reach: "all",
    a2a: "https://a2a.faithnet.io",
    vaultMcp: "https://mcp.faithnet.io",
    homeMcp: "https://home-mcp.faithnet.io",
    edge: "https://edge.faithnet.io",
  },
  // AP1, an estate of another town (chain 3432073). Public facts: its Home's OpenID configuration and its runtime's
  // `/deployments`. It has no zone of its own, so only this exact host is its Home.
  {
    id: "ap1",
    label: "AP1",
    home: "https://ap1.agenticprimitives.net",
    homeHost: "ap1.agenticprimitives.net",
    chainId: 3432073,
    enforcers: {
      timestamp: "0xCD361a250D4cFCD0978Fcd280B2Bc9AaC2B38BDB",
      allowedMethods: "0x94EF6F96F293C728627e2ADc3369757BcFAFdABF",
      allowedTargets: "0x4b1D03B365C57Ba50dA99CB33e7059E08BA81Aa6",
    },
    reach: "own",
    memberAccess: true,
    a2a: "https://ap1-estate-runtime.richardpedersen3.workers.dev",
    vaultMcp: "https://ap1-estate-vault.richardpedersen3.workers.dev",
    homeMcp: "https://ap1-estate-home-mcp.richardpedersen3.workers.dev",
    edge: "https://ap1-estate-edge.richardpedersen3.workers.dev",
  },
];

/** Whether this host is one of the estate's Homes. */
export const isHomeHost = (e: Estate, host: string): boolean =>
  host === e.homeHost ||
  (!!e.homeZone && (host === e.homeZone || host.endsWith(`.${e.homeZone}`)));

export const DEFAULT_ESTATE_IDS = "faithnet";

/** The OIDC client id this reader registers at the Home; tokens must carry it as `aud`. */
export const READER_CLIENT_ID = "seed-bible-reader";

export type EstateEnv = { ESTATE_IDS?: string; DEV_STUB_SESSIONS?: string };

/** The estates this deployment serves, in order. An unknown id drops out rather than guessing a Home. */
export function servedEstates(env: EstateEnv): Estate[] {
  const ids = (env.ESTATE_IDS ?? DEFAULT_ESTATE_IDS)
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  return ids
    .map((id) => ALL_ESTATES.find((e) => e.id === id))
    .filter((e): e is Estate => !!e);
}

export function estateById(id: string | undefined | null): Estate | null {
  return ALL_ESTATES.find((e) => e.id === id) ?? null;
}

/** Which served estate's Home issued an id_token with this `iss`, or null (a refusal upstream). */
export function estateOfIssuer(env: EstateEnv, origin: string): Estate | null {
  let u: URL;
  try {
    u = new URL(origin);
  } catch {
    return null;
  }
  if (u.pathname !== "/" && u.pathname !== "") return null;
  if (origin !== u.origin && origin !== u.origin + "/") return null;
  const h = u.hostname.toLowerCase();
  const estates = servedEstates(env);
  // Local dev: a Home on localhost issues for whichever estate this deployment serves first.
  if (u.protocol !== "https:") {
    return env.DEV_STUB_SESSIONS === "1" &&
      u.protocol === "http:" &&
      (h === "localhost" || h === "127.0.0.1")
      ? (estates[0] ?? null)
      : null;
  }
  if (u.port) return null;
  return estates.find((e) => isHomeHost(e, h)) ?? null;
}
