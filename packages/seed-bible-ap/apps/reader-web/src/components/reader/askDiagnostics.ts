import { CANON_66 } from "@seed/locus/canon";
import type { T } from "../../i18n";

// The Scripture service's run trace (`ask-run-diagnostics/1`, demo-bible-a2a src/harness/run-diagnostics.ts). Only the
// fields this view reads are typed; the rest is shown through "copy diagnostics".
export const DIAGNOSTICS_SCHEMA = "ask-run-diagnostics/1";

export type WayName =
  | "application-passages"
  | "remembered-saying"
  | "requested-evidence"
  | "nominal-relation"
  | "checkpoint-leads"
  | "memory-agreement"
  | "kb-relation"
  | "relation-lemmas"
  | "co-binding"
  | "person-binding+cue"
  | "ontology-paths"
  | "memory-keys"
  | "scene";
export type WayStatus =
  | "found"
  | "tried-nothing"
  | "not-tried"
  | "not-configured";
export type StageId =
  | "playbook"
  | "lift"
  | "lookups"
  | "plan-choice"
  | "dedicated"
  | "typed-plan"
  | "passage-finder"
  | "reader"
  | "claims"
  | "writer"
  | "check"
  | "unattributed"
  | "outcome";

export interface DiagnosticWay {
  order: number;
  way: WayName;
  status: WayStatus;
  verdict: string;
  tried: boolean;
  reason: string;
  proposed: string[];
  handedOver: string[];
  reopened: string[];
  attempts: { verses: string[]; verdict: string; reason: string }[];
  reads: number;
  ms: number | null;
  basis?: unknown;
}
export interface DiagnosticStage {
  id: StageId;
  actor: "code" | "model" | "code+model";
  status: "done" | "skipped" | "failed" | "not-reached";
  startMs: number | null;
  ms: number | null;
  reason?: string;
  modelCalls: number[];
  detail: Record<string, unknown>;
}
export interface MemoryKey {
  key: string;
  lemmas: string[];
  use: "name" | "cue";
}
export interface MemoryCall {
  startMs?: number;
  seq: number;
  ms: number;
  endpoint: string;
  request: unknown;
  status: number | null;
  reply: string | null;
  servedSha256: string | null;
  outcome: string;
  error?: string;
}
export interface DiagnosticMemory {
  status:
    | "not-configured"
    | "not-asked"
    | "answered"
    | "refused"
    | "unreachable"
    | "error";
  reason: string;
  standing: string;
  endpoint?: string | null;
  checkpoint?: string;
  tokenConfigured?: boolean;
  checkpointSha256?: {
    configured: string | null;
    served: string | null;
    match: boolean | null;
  };
  prompt: string | null;
  reply: string | null;
  keys: MemoryKey[];
  entities: { key: string; branches: string[]; labels?: (string | null)[] }[];
  dropped: { key: string; reason: string }[];
  omitted: number;
  calls: MemoryCall[];
}
export interface ModelCall {
  offeredTools?: string[];
  toolChoice?: string;
  toolUses?: { id: string | null; name: string; input: unknown }[];
  resultIds?: string[];
  seq: number;
  name: string;
  purpose: string;
  model: string | null;
  during: string;
  startMs: number;
  ms: number;
  inputTokens: number | null;
  outputTokens: number | null;
  stopReason: string | null;
  truncated: boolean;
  correction: boolean;
  codeCheck: string | null;
  problem?: string;
  error?: string;
}
/** One timed read the run made (a knowledge-graph query, an index search, a record source opened). */
export interface DiagnosticStep {
  step: string;
  /** The service's plain description of the step. */
  text: string;
  startMs: number;
  ms: number | null;
  ok: boolean | null;
  found: Record<string, unknown>;
}
export interface ExecutionMark {
  seq: number;
  at: number;
  stage: string;
  phase: "start" | "end" | "point";
  detail?: Record<string, unknown>;
}
export interface RunDiagnostics {
  runRef?: string;
  execution?: {
    marks: ExecutionMark[];
    attempts: unknown[];
    skills: unknown;
    evidence: unknown;
  };
  receipt?: {
    contract?: { name?: string };
    plan?: { decision?: unknown };
    research?: {
      calls?: {
        turn: number;
        id: string;
        name: string;
        status: string;
        input: unknown;
        note: string;
      }[];
      stop?: string;
    };
    spentBySource?: Record<string, string[]>;
    openObligations?: { state: string; requirement: string }[];
    searches?: {
      source: string;
      eligible?: number;
      retained?: number;
      occurrences?: {
        verse: string;
        status: string;
        scene: string;
        place?: string;
        scenePlaceInference?: "active" | "not-used";
        proof?: {
          rule: string;
          conclusion: string[];
          premises: { s: string; p: string; o: string; graph: string }[];
        };
      }[];
    }[];
    errors?: string[];
  };
  schema: string;
  standing: string;
  question: string;
  orchestration: string;
  totalMs: number;
  outcome: {
    kind:
      | "answer"
      | "not-stated"
      | "partial"
      | "gap"
      | "clarification"
      | "error";
    status: string | null;
    reason: string | null;
    /** The service's plain sentence for a gap, partial answer or error. */
    explanation?: string | null;
    /** What would have been needed for an answer, when the service knows. */
    needed?: string | null;
    delivered: string[];
    locus: { proposedBy?: string; verses?: string[] } | null;
  };
  /** Which path the run took after the lift, recorded by the service's code (absent in traces before 3 December 2026). */
  route?: { handledBy: string | null; sentence: string };
  steps?: DiagnosticStep[];
  stages: DiagnosticStage[];
  passageFinder: {
    ran: boolean;
    reason: string;
    cap: number;
    used: number;
    foundBy: WayName | null;
    ways: DiagnosticWay[];
  };
  memory: DiagnosticMemory;
  claims: {
    optionChecks?: {
      option: string;
      from: string[];
      graph: {
        status: string;
        seeds: string[];
        forward: { verse: string }[];
        verified: { token: string; standing: string }[];
      };
      read: string[];
      claims: string[];
      outcome: string;
    }[];
    withheld?: { id: string }[];
    delivered?: { id: string; text: string; verses: string[] }[];
    answerCheck?: string[] | null;
  };
  writer: {
    flagged?: { id: string; finding: string }[];
    repaired?: string[];
    struck?: string[];
  } | null;
  modelCalls: ModelCall[];
  notes: string[];
  /** The group research plan's per-member table ("which members of a group…"); absent on every other path. */
  groupResearch?: GroupResearch;
}

export interface GroupEvidence {
  verse: string;
  verb: string;
  lemma?: string;
  verdict: string;
  reason?: string;
  doer?: { name?: string | null; form?: string; review?: string | null } | null;
}
export interface GroupMember {
  member: string;
  canonicalId?: string;
  confidence?: number | null;
  method?: string | null;
  basis?: string | null;
  reads?: {
    events?: number;
    greekRows?: number;
    reopened?: number;
    laterScenes?: number;
  };
  evidence?: GroupEvidence[];
  deathLikeEvents?: { label?: string; refs?: string[] }[];
  later?: { title?: string; work?: string }[];
  verdict: string;
  verses?: string[];
  outsideGroup?: boolean;
}
export interface GroupResearch {
  reading?: string;
  groups?: string[];
  table?: GroupMember[];
  reads?: { name: string; rows: number; truncated?: boolean; ok?: boolean }[];
  notRead?: string[];
  notes?: string[];
}

export interface GroupRow {
  name: string;
  verdict: string;
  /** Who did it, as the Greek's doer link names it, with the link's review status when it is not reviewed. */
  by: string | null;
  /** The catalogue's event labels, when it has any. */
  events: string[];
  /** The Greek verb forms that carried the verdict. */
  verbs: string[];
  verses: string;
  /** Identity match in words, only when it is below 1. */
  identity: string | null;
  basis: string | null;
  later: number;
}

const decisive = new Set(["killed", "died-by-own-hand", "died", "foretold"]);

/** The service's identity-match method in plain words; an unknown method is shown as recorded. */
export function identityMethodText(
  t: T,
  method: string | null | undefined
): string {
  switch (method) {
    case "membership-record":
      return t("ask-diag-group-method-membership");
    case "name+apostle-list":
      return t("ask-diag-group-method-name-list");
    case "name+apostle-list (set-level)":
      return t("ask-diag-group-method-name-list-set");
    case "name+tipnr-first-reference":
      return t("ask-diag-group-method-first-reference");
    case "name-variant+apostle-list":
      return t("ask-diag-group-method-variant-list");
    case "first-mention-context":
      return t("ask-diag-group-method-first-mention");
    default:
      return method ?? t("ask-diag-group-method-unrecorded");
  }
}

/** One plain row per member of the group research table, built only from the recorded fields. */
export function groupRows(t: T, g: GroupResearch): GroupRow[] {
  const twelve = /\bTwelve\b/.test(g.reading ?? "");
  return (g.table ?? []).map((m) => {
    const ev = (m.evidence ?? []).filter((e) => decisive.has(e.verdict));
    const foretold = ev.filter((e) => e.verdict === "foretold");
    const narrated = ev.filter((e) => e.verdict !== "foretold");
    let verdict =
      m.verdict === "killed"
        ? t("ask-diag-group-killed")
        : m.verdict === "died-not-killed"
          ? t("ask-diag-group-died-not-killed")
          : m.verdict === "no-death-recorded"
            ? foretold.length
              ? t("ask-diag-group-foretold")
              : t("ask-diag-group-no-death")
            : m.verdict;
    if (m.outsideGroup)
      verdict =
        (twelve
          ? t("ask-diag-group-outside-twelve")
          : t("ask-diag-group-outside")) +
        "; " +
        verdict;
    const shown = narrated.length ? narrated : foretold;
    const doers = [
      ...new Set(
        shown
          .filter((e) => e.doer?.name)
          .map(
            (e) =>
              e.doer!.name! +
              (e.doer!.review && e.doer!.review !== "reviewed"
                ? " (" +
                  t("ask-diag-group-link-review", { status: e.doer!.review }) +
                  ")"
                : "")
          )
      ),
    ];
    const verses = m.verses?.length ? m.verses : foretold.map((e) => e.verse);
    const confidence = typeof m.confidence === "number" ? m.confidence : null;
    return {
      name: m.member,
      verdict,
      by: doers.length ? doers.join(", ") : null,
      events: [
        ...new Set(
          (m.deathLikeEvents ?? [])
            .map((e) => e.label)
            .filter((l): l is string => !!l)
        ),
      ],
      verbs: [...new Set(shown.map((e) => e.verb).filter(Boolean))],
      verses: versesText(verses),
      identity:
        confidence === null || confidence < 1
          ? identityMethodText(t, m.method) +
            ", " +
            (confidence === null
              ? t("ask-diag-group-no-confidence")
              : String(confidence))
          : null,
      basis: m.basis ?? null,
      later: m.later?.length ?? m.reads?.laterScenes ?? 0,
    };
  });
}

export function isRunDiagnostics(value: unknown): value is RunDiagnostics {
  const v = value as Partial<RunDiagnostics> | null;
  return (
    !!v &&
    v.schema === DIAGNOSTICS_SCHEMA &&
    Array.isArray(v.stages) &&
    !!v.passageFinder &&
    Array.isArray(v.passageFinder.ways) &&
    !!v.memory &&
    !!v.outcome
  );
}

const bookNames = new Map(CANON_66.map(([, osis, name]) => [osis, name]));
const parse = (ref: string) => {
  const m = /^([1-3]?[A-Za-z]+)\.(\d+)\.(\d+)/.exec(ref);
  return m ? { book: m[1]!, chapter: Number(m[2]), verse: Number(m[3]) } : null;
};

/** "John.3.23" → "John 3:23"; consecutive verses join into ranges ("Luke 1:13–15"); a book is named once. */
export function versesText(refs: readonly string[], max = 6): string {
  const rows = [...new Set(refs)]
    .map(parse)
    .filter((r): r is NonNullable<ReturnType<typeof parse>> => !!r);
  const groups: { book: string; chapter: number; from: number; to: number }[] =
    [];
  for (const r of rows) {
    const g = groups.at(-1);
    if (
      g &&
      g.book === r.book &&
      g.chapter === r.chapter &&
      r.verse === g.to + 1
    )
      g.to = r.verse;
    else
      groups.push({
        book: r.book,
        chapter: r.chapter,
        from: r.verse,
        to: r.verse,
      });
  }
  const parts = groups.map((g, i) => {
    const sameBook = i > 0 && groups[i - 1]!.book === g.book;
    const name = sameBook ? "" : (bookNames.get(g.book) ?? g.book) + " ";
    return name + g.chapter + ":" + g.from + (g.to > g.from ? "–" + g.to : "");
  });
  const shown = parts.slice(0, max);
  if (parts.length > max) shown.push("+" + (parts.length - max));
  if (shown.length <= 1) return shown[0] ?? "";
  return shown.slice(0, -1).join(", ") + " and " + shown.at(-1);
}

export function durationText(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "";
  return ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(1) + " s";
}

/** The plain-language name of each way of finding the passage, as the architecture page names them. */
export function wayLabel(t: T, way: WayName): string {
  return {
    "application-passages": t("ask-diag-way-application-passages"),
    "remembered-saying": t("ask-diag-way-remembered-saying"),
    "requested-evidence": t("ask-diag-way-requested-evidence"),
    "nominal-relation": t("ask-diag-way-nominal-relation"),
    "checkpoint-leads": t("ask-diag-way-checkpoint-leads"),
    "memory-agreement": t("ask-diag-way-memory-agreement"),
    "kb-relation": t("ask-diag-way-kb-relation"),
    "relation-lemmas": t("ask-diag-way-relation-lemmas"),
    "co-binding": t("ask-diag-way-co-binding"),
    "person-binding+cue": t("ask-diag-way-person-cue"),
    "ontology-paths": t("ask-diag-way-ontology-paths"),
    "memory-keys": t("ask-diag-way-memory-keys"),
    scene: t("ask-diag-way-scene"),
  }[way];
}

/** The memory model's keys in words: a name by its English label, any other key as the Greek word itself. */
export function memoryKeysText(t: T, memory: DiagnosticMemory): string {
  const labels = new Map(
    memory.entities.map((e) => [
      e.key,
      [...new Set((e.labels ?? []).filter((l): l is string => !!l))],
    ])
  );
  const words = memory.keys.map((k) => {
    const named = labels.get(k.key);
    return k.use === "name" && named?.length
      ? named.join(" / ")
      : t("ask-diag-greek-word", { word: k.key });
  });
  return words.length <= 1
    ? (words[0] ?? "")
    : words.slice(0, -1).join(", ") +
        " " +
        t("ask-diag-and") +
        " " +
        words.at(-1);
}

const basisOf = (w: DiagnosticWay) =>
  (w.basis ?? {}) as Record<string, unknown>;

/** Names of the proposed relatives a family search handed over (the people index's labels). */
function relativeLabels(w: DiagnosticWay): string[] {
  const pairs = (basisOf(w).pairs ?? []) as {
    label?: string | null;
    verses?: string[];
  }[];
  const opened = new Set(w.reopened);
  return [
    ...new Set(
      pairs
        .filter((p) => p.label && (p.verses ?? []).some((v) => opened.has(v)))
        .map((p) => p.label!)
    ),
  ];
}

export interface RunDescription {
  route: string[];
  worked: string[];
  didNot: string[];
}

/**
 * What worked and what did not, in plain words, built only from the trace by fixed templates. No model is involved and
 * no internal identifier appears in a sentence (ids stay in the detail panels).
 */
export function describeRun(trace: RunDiagnostics, t: T): RunDescription {
  const route: string[] = [];
  const worked: string[] = [];
  const didNot: string[] = [];
  const finder = trace.passageFinder;
  const stage = (id: StageId) => trace.stages.find((s) => s.id === id);
  const lift = stage("lift")?.detail as { versesNamed?: string[] } | undefined;
  const choice = stage("plan-choice")?.detail as
    | { namesVerse?: boolean; finder?: boolean }
    | undefined;

  // The route is the path the service's code recorded; this view never guesses one.
  if (trace.orchestration === "off") route.push(t("ask-diag-route-off"));
  else if (choice?.namesVerse && lift?.versesNamed?.length)
    route.push(
      t("ask-diag-route-named", { verses: versesText(lift.versesNamed) })
    );
  else if (finder.ran) route.push(t("ask-diag-route-finder"));
  else if (trace.route?.sentence) route.push(trace.route.sentence);
  else route.push(t("ask-diag-route-unrecorded"));

  // A people-index lookup that identified the person is a result in itself, whatever it found.
  const people = trace.steps?.find(
    (s) => s.step === "people-index" && s.ok && s.found.found === true
  );
  if (people && typeof people.found.label === "string")
    worked.push(
      t("ask-diag-people-found", {
        name: people.found.label,
        count: Number(people.found.relatives ?? 0),
      })
    );

  const memory = trace.memory;
  for (const w of finder.ways) {
    const label = wayLabel(t, w.way);
    const verses = versesText(w.reopened.length ? w.reopened : w.handedOver);
    if (w.status === "found") {
      if (w.way === "memory-keys")
        worked.push(
          t("ask-diag-found-memory", {
            keys: memoryKeysText(t, memory),
            verses,
          })
        );
      else if (w.way === "kb-relation" && relativeLabels(w).length)
        worked.push(
          t("ask-diag-found-relation", {
            verses,
            names: relativeLabels(w).join(" " + t("ask-diag-and") + " "),
          })
        );
      else if (w.way === "person-binding+cue" && "typedFlow" in basisOf(w))
        worked.push(t("ask-diag-found-typed", { verses }));
      else worked.push(t("ask-diag-found", { way: label, verses }));
      continue;
    }
    if (w.way === "memory-keys") continue; // described with the memory step below
    if (w.status === "not-configured")
      didNot.push(t("ask-diag-way-unavailable", { way: label }));
    else if (w.status === "tried-nothing") {
      const read = w.handedOver.length || w.reopened.length;
      // A way's reads are the passage reads it spent from the finder's cap (the same numbers as "N of 4 used"); the
      // typed flow reopens records outside that cap, so it spends none and must not be shown as spending one.
      didNot.push(
        !read
          ? t("ask-diag-way-none", { way: label })
          : w.reads
            ? t("ask-diag-way-read-nothing", {
                way: label,
                verses,
                count: w.reads,
              })
            : t("ask-diag-way-reopened-nothing", { way: label, verses })
      );
    }
  }

  const memoryWay = finder.ways.find((w) => w.way === "memory-keys");
  const foundWay = finder.ways.find((w) => w.status === "found");
  // The memory step is only reported when the run reached it: an earlier way's find makes it moot.
  const memoryReached =
    !!memoryWay && (!foundWay || foundWay.order >= memoryWay.order);
  if (finder.ran && memoryReached) {
    const keys = memoryKeysText(t, memory);
    if (memory.status === "not-configured")
      didNot.push(t("ask-diag-memory-not-configured"));
    else if (memory.status === "unreachable")
      didNot.push(
        t("ask-diag-memory-unreachable", {
          time: durationText(memory.calls.at(-1)?.ms ?? 0),
        })
      );
    else if (memory.status === "error") didNot.push(t("ask-diag-memory-error"));
    else if (memory.status === "refused")
      didNot.push(t("ask-diag-memory-refused"));
    else if (
      memory.status === "answered" &&
      memoryWay &&
      memoryWay.status !== "found"
    ) {
      const read = memoryWay.handedOver.length || memoryWay.reopened.length;
      didNot.push(
        !keys
          ? t("ask-diag-memory-no-keys")
          : read
            ? t("ask-diag-memory-wrong", {
                keys,
                verses: versesText(
                  memoryWay.reopened.length
                    ? memoryWay.reopened
                    : memoryWay.handedOver
                ),
                count: memoryWay.reads || 1,
              })
            : t("ask-diag-memory-no-passage", { keys })
      );
    }
    if (memory.checkpointSha256?.match === false)
      didNot.push(t("ask-diag-memory-digest"));
  }
  if (finder.ran) {
    if (!finder.foundBy && finder.used >= finder.cap)
      didNot.push(t("ask-diag-cap", { count: finder.cap }));
  }

  const withheld = trace.claims.withheld?.length ?? 0;
  if (withheld) didNot.push(t("ask-diag-claims-withheld", { count: withheld }));
  const repaired = trace.writer?.repaired?.length ?? 0;
  const struck = trace.writer?.struck?.length ?? 0;
  if (repaired && repaired > struck)
    worked.push(t("ask-diag-writer-repaired", { count: repaired - struck }));
  if (struck) didNot.push(t("ask-diag-writer-struck", { count: struck }));

  const truncated = trace.modelCalls.filter((c) => c.truncated).length;
  if (truncated) didNot.push(t("ask-diag-truncated", { count: truncated }));
  const retried = trace.modelCalls.filter((c) => c.correction).length;
  if (retried) didNot.push(t("ask-diag-retried", { count: retried }));

  const o = trace.outcome;
  if (o.kind === "answer" || o.kind === "partial") {
    if (o.delivered.length)
      worked.push(
        t("ask-diag-answer-rests", { verses: versesText(o.delivered) })
      );
    if (o.kind === "partial") didNot.push(t("ask-diag-partial"));
  } else if (o.kind === "not-stated") {
    // A verified negative is an answer of its own kind: what the passages searched do not say.
    worked.push(t("ask-diag-not-stated"));
    if (o.delivered.length)
      worked.push(
        t("ask-diag-not-stated-read", { verses: versesText(o.delivered) })
      );
  } else if (o.kind === "gap")
    didNot.push(
      o.explanation
        ? o.explanation
        : finder.ran && !finder.foundBy
          ? t("ask-diag-gap-finder")
          : t("ask-diag-gap")
    );
  else if (o.kind === "error")
    didNot.push(o.explanation ?? t("ask-diag-error"));
  if ((o.kind === "gap" || o.kind === "partial") && o.needed)
    didNot.push(t("ask-diag-needed", { needed: o.needed }));
  const unattributed = stage("unattributed");
  if (unattributed?.ms)
    didNot.push(
      t("ask-diag-unattributed", { time: durationText(unattributed.ms) })
    );
  return { route, worked, didNot };
}
