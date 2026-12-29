// THE SCRIPTURE AGENT'S MEMBERS' SERVICE — the reader's side of it. The person asks; the Scripture agent asks THEIR
// agent for two credentials; they approve or decline at their Home; then the service opens for a while. This page sees
// only which of those it is: never a credential, and nothing about the person. It asks once per press (a second ask
// would be a second question to the person) and only looks while an ask is waiting.
import { signal } from "@preact/signals";

export type MembersState =
  | "idle"
  | "asking"
  | "waiting"
  | "open"
  | "declined"
  | "refused"
  | "ended"
  | "failed";
export type Reading = {
  edition: string;
  text?: string;
  commitmentVerified?: boolean;
  citation?: string;
  error?: string;
};
type Reply = {
  ok?: boolean;
  access?: string;
  state?: MembersState;
  until?: string;
  code?: string;
  error?: string;
  reference?: string;
  readings?: Reading[];
};
const LOOK_EVERY_MS = 3_000;
/** The Scripture agent stops waiting after ten minutes; a little longer here, so its own word is what is shown. */
const LOOK_FOR_MS = 11 * 60_000;

export function createScriptureMembers(deps: {
  base: string;
  bearer: () => string | null;
  fetchImpl?: typeof fetch;
  wait?: (ms: number) => Promise<void>;
  now?: () => number;
}) {
  const f = deps.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const wait =
    deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? (() => Date.now());
  const state = signal<MembersState>("idle");
  const error = signal<string | null>(null);
  const until = signal<string | null>(null);
  const comparison = signal<{
    reference: string;
    readings: Reading[];
  } | null>(null);
  const comparing = signal(false);
  let access: string | null = null;
  /** Whose ask is in hand: a reset (signing out, someone else signing in) drops every answer still on its way. */
  let turn = 0;

  async function call(path: string, body?: unknown): Promise<Reply> {
    const token = deps.bearer();
    if (!token) return { ok: false, code: "signed_out" };
    const res = await f(`${deps.base}/api/scripture-members${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }).catch(() => null);
    if (!res) return { ok: false, code: "unreachable" };
    return (await res
      .json()
      .catch(() => ({ ok: false, code: "unreachable" }))) as Reply;
  }

  function reset() {
    turn++;
    access = null;
    state.value = "idle";
    error.value = null;
    until.value = null;
    comparison.value = null;
    comparing.value = false;
  }
  function take(r: Reply) {
    if (!r.ok || !r.state) {
      // An ask the Scripture agent no longer knows, or could not be made.
      state.value = r.code === "not_found" ? "ended" : "failed";
      error.value = r.error ?? null;
      return;
    }
    state.value = r.state;
    until.value = r.until ?? null;
  }

  async function ask(): Promise<void> {
    if (state.value === "asking" || state.value === "waiting") return;
    reset();
    const mine = turn;
    state.value = "asking";
    const r = await call("/ask", {});
    if (mine !== turn) return;
    access = r.access ?? null;
    take(r);
    const stop = now() + LOOK_FOR_MS;
    while (
      mine === turn &&
      state.peek() === ("waiting" as MembersState) &&
      access
    ) {
      if (now() > stop) {
        state.value = "ended";
        return;
      }
      await wait(LOOK_EVERY_MS);
      if (mine !== turn) return;
      const s = await call(`?access=${encodeURIComponent(access)}`);
      if (mine !== turn) return;
      // A look that did not get through is only a missed look; the ask itself still stands.
      if (!s.ok && s.code === "unreachable") continue;
      take(s);
    }
  }

  async function compare(reference: string): Promise<void> {
    if (!access || state.value !== "open" || comparing.value) return;
    const mine = turn;
    comparing.value = true;
    error.value = null;
    const r = await call("/compare", { access, reference });
    if (mine !== turn) return;
    comparing.value = false;
    if (r.ok && r.readings)
      comparison.value = {
        reference: r.reference ?? reference,
        readings: r.readings,
      };
    else {
      comparison.value = null;
      if (r.code === "not_open") state.value = "ended";
      else error.value = r.error ?? "";
    }
  }

  return { state, error, until, comparison, comparing, ask, compare, reset };
}
