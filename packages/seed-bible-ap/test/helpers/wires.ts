// A synthetic ask-as-me wire the way the Home mints one (ap-home `issueAskAsMeDelegation`): reader → asking key,
// Timestamp(0, validUntil) + AllowedMethods([harness.ask]) + AllowedTargets([reader]), ROOT authority. Signed with a throwaway custodian key
// — tests check the SHAPE this workspace demands; the person's agent is what verifies the signature.
import { skillSelector } from "@agenticprimitives/a2a";
import {
  encodeTimestampTerms,
  encodeAllowedMethodsTerms,
  encodeAllowedTargetsTerms,
  hashDelegation,
  ROOT_AUTHORITY,
} from "@agenticprimitives/delegation";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";
import type { DelegationWire, WireDb } from "../../apps/reader-a2a/src/wires";

// The Home's Faithchain deployment, generation 5 (ap-home deployments/json/faithchain-5.json).
// Keep issuer fixtures independent of the reader's configuration so a stale deployment fails the test.
const HOME = {
  timestamp: "0x76dF0b72503277A1e3569D99Dd0087DCA54729BD",
  allowedMethods: "0xd37fb3E8C74e2D3bed57fef089CF5DA676c5d596",
  allowedTargets: "0xc06d148E6E993C229F6Ae9e979d07A988dF26fA4",
  delegationManager: "0xce989BAc7A99F33d4101768F2B09AeA2a1358345",
} as const;

export const TEST_READER_KEY =
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as Hex;
export const TEST_ASK_KEY =
  "0x8b3a350cf5c34c9194ca85829a2df0ec3153be0318b5e2d3348e872092edffba" as Hex;

export async function syntheticAskAsMeWire(opts: {
  reader: string;
  askKey: string;
  validUntil?: number;
  skill?: string;
  target?: string;
  /** Another chain's enforcers; the town's by default. */
  enforcers?: {
    timestamp: string;
    allowedMethods: string;
    allowedTargets: string;
  };
}): Promise<DelegationWire> {
  const validUntil =
    opts.validUntil ?? Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 30;
  const enforcers = opts.enforcers ?? HOME;
  const caveats = [
    {
      enforcer: enforcers.timestamp,
      terms: encodeTimestampTerms(0, validUntil),
      args: "0x",
    },
    {
      enforcer: enforcers.allowedMethods,
      terms: encodeAllowedMethodsTerms([
        skillSelector(opts.skill ?? "harness.ask"),
      ]),
      args: "0x",
    },
    {
      enforcer: enforcers.allowedTargets,
      terms: encodeAllowedTargetsTerms([(opts.target ?? opts.reader) as Hex]),
      args: "0x",
    },
  ];
  const salt = 1n;
  const unsigned = {
    delegator: opts.reader as Hex,
    delegate: opts.askKey as Hex,
    authority: ROOT_AUTHORITY,
    caveats: caveats as never,
    salt,
    signature: "0x" as Hex,
  };
  const signature = await privateKeyToAccount(TEST_READER_KEY).signMessage({
    message: {
      raw: hashDelegation(unsigned, 34348, HOME.delegationManager),
    },
  });
  return { ...unsigned, caveats, salt: salt.toString(), signature };
}

/** A D1 stand-in for the one table the wire store uses. Only the statements `wires/index.ts` issues are answered. */
export function fakeWireDb(): WireDb {
  const rows = new Map<string, { wire_json: string; connected_at: number }>();
  const prepare = (sql: string) => {
    let args: unknown[] = [];
    const stmt = {
      bind: (...a: unknown[]) => {
        args = a;
        return stmt;
      },
      first: async <T>() => {
        const r = rows.get(String(args[0]));
        return (r ? { wire_json: r.wire_json } : null) as T | null;
      },
      run: async () => {
        if (sql.startsWith("INSERT"))
          rows.set(String(args[0]), {
            wire_json: String(args[1]),
            connected_at: Number(args[2]),
          });
        else if (sql.startsWith("DELETE")) rows.delete(String(args[0]));
        return { success: true } as never;
      },
    };
    return stmt;
  };
  return { prepare } as unknown as WireDb;
}
