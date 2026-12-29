// The plain-language account of an Ask run, built by code from the Scripture service's recorded traces
// (test/fixtures/ask-diagnostics, written by demo-bible-a2a scripts/greek/record-diagnostics.mts).
import { describe, expect, it } from "vitest";
import i18next from "i18next";
import en from "../../../apps/reader-web/src/i18n/en.json";
import {
  describeRun,
  groupRows,
  isRunDiagnostics,
  versesText,
  type RunDiagnostics,
} from "../../../apps/reader-web/src/components/reader/askDiagnostics";
import indexFind from "../../fixtures/ask-diagnostics/index-find.json";
import memoryFind from "../../fixtures/ask-diagnostics/memory-find.json";
import gap from "../../fixtures/ask-diagnostics/gap-every-way.json";
import unreachable from "../../fixtures/ask-diagnostics/memory-unreachable.json";
import namedVerse from "../../fixtures/ask-diagnostics/named-verse.json";
import live from "../../fixtures/ask-diagnostics/live-memory-gap.json";
import peopleIndexGap from "../../fixtures/ask-diagnostics/people-index-gap.json";
import relationNotStated from "../../fixtures/ask-diagnostics/relation-not-stated.json";
import groupPlan from "../../fixtures/ask-diagnostics/group-plan-killed.json";

const i18n = i18next.createInstance();
await i18n.init({
  lng: "en",
  resources: { en: { translation: en } },
  interpolation: { escapeValue: false },
});
const t = (key: string, options?: Record<string, unknown>) =>
  String(i18n.t(key, options));
const trace = (f: { diagnostics: unknown }) => {
  expect(isRunDiagnostics(f.diagnostics)).toBe(true);
  return f.diagnostics as RunDiagnostics;
};
const internal =
  /kb:|person-binding|co-binding|memory-keys|ontology-paths|kb-relation|relation-lemmas|John\.3\.23|G\d{2,}|\bc\d\b|ladder/;

describe("verse wording", () => {
  it("joins consecutive verses into ranges and names a book once", () => {
    expect(versesText(["Luke.1.13", "Luke.1.14", "Luke.1.15"])).toBe(
      "Luke 1:13–15"
    );
    expect(versesText(["Acts.9.11", "Acts.15.22"])).toBe("Acts 9:11 and 15:22");
    expect(versesText(["1Tim.6.13", "Acts.3.13", "Acts.3.14"])).toBe(
      "1 Timothy 6:13 and Acts 3:13–14"
    );
    expect(
      versesText(["John.1.1", "John.2.1", "John.3.1", "John.4.1"], 2)
    ).toBe("John 1:1, 2:1 and +2");
  });
});

describe("what worked and what did not", () => {
  it("a find by an index way: the typed Greek search found the passage", () => {
    const d = describeRun(trace(indexFind), t);
    expect(d.route).toEqual([
      "The question named no verse, so the passage finder searched for one.",
    ]);
    expect(d.worked).toEqual([
      "The typed Greek search found John 3:23, and its answer passed the read-back.",
      "The answer rests on John 3:23.",
    ]);
    expect(d.didNot).toEqual([]);
  });

  it("a find that needed a memory key, and the writer's repair", () => {
    const d = describeRun(trace(memoryFind), t);
    expect(d.worked).toEqual([
      "The memory model suggested John and Aenon; that led to John 3:23, where the reader confirmed the answer.",
      "The independent check flagged 1 sentence; the writer rewrote it and it passed.",
      "The answer rests on John 3:23.",
    ]);
    expect(d.didNot).toEqual([
      "A person plus cue words proposed no passage.",
      "Ontology paths proposed no passage.",
    ]);
  });

  it("a gap with every way failed: each failure, the wrong memory key and the reads it spent", () => {
    const d = describeRun(trace(gap), t);
    expect(d.worked).toEqual([]);
    expect(d.didNot).toEqual([
      "Family relations from the knowledge graph proposed no passage.",
      "A person plus cue words led to John 3:23, which did not state the answer (1 passage read spent).",
      "Ontology paths proposed no passage.",
      "Scene is not available in this service, so it was skipped.",
      "The memory model suggested the word «Παῦλος»; that led to John 3:23, which did not state the answer (1 passage read spent).",
      "Every way of the passage finder was tried within its limits; no passage it proposed states the asked detail.",
      "Needed for an answer: A proposed passage whose Greek states the asked detail, or a way that can propose one.",
    ]);
  });

  it("a way that reopened records but spent no read from the cap is not shown as spending one (agrees with N of 4 used)", () => {
    const g = structuredClone(gap) as { diagnostics: any };
    const w = g.diagnostics.passageFinder.ways.find(
      (x: any) => x.way === "person-binding+cue"
    );
    w.reads = 0;
    g.diagnostics.passageFinder.used = g.diagnostics.passageFinder.ways.reduce(
      (n: number, x: any) => n + x.reads,
      0
    );
    const d = describeRun(trace(g), t);
    expect(d.didNot).toContain(
      "A person plus cue words led to John 3:23, which did not state the answer (records reopened outside the passage-read cap; no read spent)."
    );
    expect(
      d.didNot.filter((x) =>
        /^A person plus cue words.*1 passage read spent/.test(x)
      )
    ).toEqual([]);
  });

  it("an unreachable memory model is said plainly, with the time it waited", () => {
    const d = describeRun(trace(unreachable), t);
    expect(d.didNot).toContainEqual(
      expect.stringMatching(
        /^The memory model could not be reached \(gave up after \d+ ms\), so that step was skipped\.$/
      )
    );
  });

  it("a people-index lookup that ends the run says so, and says no passage was read (live case, 3 December 2026)", () => {
    const tr = trace(peopleIndexGap);
    const d = describeRun(tr, t);
    expect(d.route).toEqual([
      "The question asks about a family relationship, so the people index (knowledge graph) was searched, and its record ended the run; no passage was searched or read.",
    ]);
    expect(d.route.join(" ")).not.toMatch(/dedicated search handled/);
    expect(d.worked).toEqual([
      "The people index identified Jesus; it lists no relative of the kind asked.",
    ]);
    expect(d.didNot).toEqual([
      "The people index identified the person and records no relative of the kind asked. That search reads the people index only: no passage was searched or read, so it does not show whether a passage mentions one.",
      "Needed for an answer: A passage search on the person and the relationship word, with the verses read in the Greek. The passage finder does not run after this lookup (see the plan choice).",
    ]);
    const stage = (id: string) => tr.stages.find((s) => s.id === id)!;
    expect(stage("passage-finder").reason).toBe(
      "eligible, but not reached: the people-index lookup ended the run first (relation-unattested)"
    );
    expect(stage("typed-plan").reason).toMatch(
      /^not eligible: the people index identified Jesus/
    );
    for (const s of tr.stages)
      if (s.status !== "done") expect(s.reason, s.id).toMatch(/\S/);
  });

  it("an older trace without a recorded route says so instead of guessing", () => {
    const old = structuredClone(trace(peopleIndexGap));
    delete old.route;
    expect(describeRun(old, t).route).toEqual([
      "This trace does not record which path handled the question.",
    ]);
  });

  it("a named verse goes straight to the reader", () => {
    const d = describeRun(trace(namedVerse), t);
    expect(d.route).toEqual([
      "The question named John 3:23, so the reader went straight to it.",
    ]);
  });

  it("the hosted memory model's real reply appears as a lead, not as evidence", () => {
    const tr = trace(live);
    expect(tr.memory.reply).toBe("Ζαχαρίας");
    expect(tr.memory.checkpointSha256?.match).toBe(true);
    expect(describeRun(tr, t).didNot).toContain(
      "The memory model suggested the word «Ζαχαρίας»; that led to John 3:23, which did not state the answer (1 passage read spent)."
    );
  });

  it("says when the memory model is not configured, refuses, or reports another version", () => {
    const base = trace(memoryFind);
    const variant = (
      memory: Partial<RunDiagnostics["memory"]>,
      way: Partial<RunDiagnostics["passageFinder"]["ways"][number]> = {}
    ) => {
      const copy = structuredClone(base);
      Object.assign(copy.memory, memory);
      Object.assign(copy.passageFinder.ways[4]!, {
        status: "not-configured",
        ...way,
      });
      copy.passageFinder.foundBy = null;
      return describeRun(copy, t).didNot;
    };
    expect(variant({ status: "not-configured" })).toContain(
      "The memory model is not configured, so that step was skipped."
    );
    expect(
      variant({ status: "refused" }, { status: "tried-nothing" })
    ).toContainEqual(
      expect.stringMatching(
        /“it is not written” \(οὐ γέγραπται\).*not evidence/
      )
    );
    expect(
      variant({
        checkpointSha256: { configured: "a", served: "b", match: false },
      })
    ).toContain(
      "The memory server reported a different model version from the one configured."
    );
  });

  it("no sentence carries an internal identifier", () => {
    for (const f of [
      indexFind,
      memoryFind,
      gap,
      unreachable,
      namedVerse,
      live,
      peopleIndexGap,
      relationNotStated,
    ]) {
      const d = describeRun(trace(f), t);
      for (const s of [...d.route, ...d.worked, ...d.didNot])
        expect(s).not.toMatch(internal);
    }
  });

  it("a verified negative is an answer of its own kind, not a gap", () => {
    const d = describeRun(trace(relationNotStated), t);
    expect(d.route).toEqual([
      "The question named no verse, so the passage finder searched for one.",
    ]);
    expect(d.worked).toContain(
      "The Greek was searched for the person with the relationship words; no passage it ties to the person states the relationship, so the answer says what the passages searched do not say."
    );
    expect(d.worked).toContainEqual(
      expect.stringMatching(/people index.*Jesus/i)
    );
    expect(d.didNot).toContain(
      "The person with the relationship words proposed no passage."
    );
    expect(d.didNot.join(" ")).not.toMatch(
      /no answer was given|without a verified answer/
    );
  });

  it("is deterministic: the same trace always gives the same words", () => {
    expect(describeRun(trace(gap), t)).toEqual(describeRun(trace(gap), t));
  });
});

describe("group research table (live run: what desciples also were killed)", () => {
  const rows = groupRows(t, trace(groupPlan).groupResearch!);
  const row = (name: string) => rows.find((r) => r.name.startsWith(name))!;

  it("has one row per member, the Twelve with Matthias and Stephen outside them", () => {
    expect(rows).toHaveLength(14);
  });

  it("puts each verdict in plain words with its doer, event and verses", () => {
    expect(row("James (son of Salome")).toMatchObject({
      verdict: "killed",
      by: "Herod (link unreviewed)",
      events: ["Herod kills James"],
      verbs: ["ἀνεῖλεν"],
      verses: "Acts 12:2",
      identity:
        "matched by name and the apostle lists, as a pair (which is which is not recorded), 0.5",
    });
    expect(row("Judas (son of Simon)")).toMatchObject({
      verdict: "died, not killed",
      verses: "Matthew 27:5",
      identity: null,
    });
    expect(row("Peter")).toMatchObject({
      verdict: "foretold, not narrated",
      verses: "John 21:19",
      later: 3,
    });
    expect(row("Thomas").verdict).toBe(
      "no death recorded in the New Testament"
    );
    expect(row("Stephen")).toMatchObject({
      verdict: "not of the Twelve; killed",
      verses: "Acts 7:59",
      identity: "linked by the context of the first mention, 0.6",
    });
    expect(row("Simon").identity).toBe(
      "matched by name and the apostle lists, 0.8"
    );
  });

  it("is absent when the run took another path", () => {
    expect(trace(memoryFind).groupResearch).toBeUndefined();
  });
});
