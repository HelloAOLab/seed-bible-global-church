// The plain-language account of an Ask run, built by code from the Scripture service's recorded traces
// (test/fixtures/ask-diagnostics, written by demo-bible-a2a scripts/greek/record-diagnostics.mts).
import { describe, expect, it } from "vitest";
import i18next from "i18next";
import en from "../../../apps/reader-web/src/i18n/en.json";
import {
  describeRun,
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
  /kb:|person-binding|co-binding|memory-keys|ontology-paths|kb-relation|John\.3\.23|G\d{2,}|\bc\d\b|ladder/;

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
      "No way found a passage that states the answer, so no answer was given.",
    ]);
  });

  it("an unreachable memory model is said plainly, with the time it waited", () => {
    const d = describeRun(trace(unreachable), t);
    expect(d.didNot).toContainEqual(
      expect.stringMatching(
        /^The memory model could not be reached \(gave up after \d+ ms\), so that step was skipped\.$/
      )
    );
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
    ]) {
      const d = describeRun(trace(f), t);
      for (const s of [...d.route, ...d.worked, ...d.didNot])
        expect(s).not.toMatch(internal);
    }
  });

  it("is deterministic: the same trace always gives the same words", () => {
    expect(describeRun(trace(gap), t)).toEqual(describeRun(trace(gap), t));
  });
});
