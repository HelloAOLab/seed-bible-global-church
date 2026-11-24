import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  chapterResearchMatches,
  researchPhrases,
  type SourceResearch,
} from "@seed/scripture/sourceResearch";
import {
  normalizeChapter,
  type ChapterInterpretations,
} from "../../../apps/reader-web/src/extensions/interpretations";

const greek = [
  { slot: 1, text: "Παῦλος" },
  { slot: 2, text: "καί" },
];
const decision = {
  slots: [1, 2],
  supported: "δέ",
  open: "τί;",
  preserve: "μέν",
  witnesses: [],
};
const research: SourceResearch = {
  schema: "rbs-source-research/1",
  greek,
  greekDecisions: [decision],
  alignments: [{ slot: 1, english: "Paul" }],
};
const words = "Paul and a companion.";
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const textDigest = "0x" + digest(JSON.stringify(words));
const verse = {
  osis: "Phil.1.1",
  verse: 1,
  text: words,
  interpretation: { sourceProposal: { textDigest, sourceResearch: research } },
};
const canonical =
  '[{"osis":"Phil.1.1","sourceResearch":{"alignments":[{"english":"Paul","slot":1}],"greek":[{"slot":1,"text":"Παῦλος"},{"slot":2,"text":"καί"}],"greekDecisions":[{"open":"τί;","preserve":"μέν","slots":[1,2],"supported":"δέ","witnesses":[]}],"schema":"rbs-source-research/1"},"textDigest":' +
  JSON.stringify(textDigest) +
  "}]";

describe("Greek chapter study", () => {
  it("binds the exact source, English and OSIS reference to the signed chapter hash", async () => {
    const hash = digest(canonical);
    expect(await chapterResearchMatches([verse], "Phil.1", hash)).toBe(true);
    expect(await chapterResearchMatches([verse], "Phil.1")).toBe(false);
    expect(await chapterResearchMatches([verse, verse], "Phil.1", hash)).toBe(
      false
    );
    expect(
      await chapterResearchMatches(
        [{ ...verse, text: "Another wording" }],
        "Phil.1",
        hash
      )
    ).toBe(false);
    const changed = structuredClone(verse);
    changed.interpretation.sourceProposal.sourceResearch.greekDecisions[0]!.open =
      "changed";
    expect(await chapterResearchMatches([changed], "Phil.1", hash)).toBe(false);
    expect(await chapterResearchMatches([verse], "Phil.2", hash)).toBe(false);
  });
  it("does not trust any transport claim of verification", () => {
    const input = {
      verses: [{ ...verse, sourceResearchVerified: true }],
    } as unknown as ChapterInterpretations;
    expect(normalizeChapter(input).verses[0]!.sourceResearchVerified).toBe(
      false
    );
  });
  it("marks unique word-bounded phrases and keeps ambiguous, overlapping and unreviewed alignments in the verse study", () => {
    const d = {
      ...research,
      greekDecisions: [decision, { ...decision, slots: [1] }],
    };
    expect(researchPhrases("Paul, Pauline and a companion.", d)).toEqual([
      { start: 0, end: 4, decisions: [1, 0] },
    ]);
    expect(researchPhrases("Paul met Paul.", d)).toEqual([]);
    expect(researchPhrases("Pauline", d)).toEqual([]);
    expect(
      researchPhrases(words, {
        ...d,
        alignments: [{ slot: 7, english: "Paul" }],
      })
    ).toEqual([]);
    expect(
      researchPhrases(words, {
        ...d,
        alignments: [
          { slot: 1, english: "Paul" },
          { slot: 2, english: "Paul and" },
        ],
      })
    ).toEqual([]);
  });
});
