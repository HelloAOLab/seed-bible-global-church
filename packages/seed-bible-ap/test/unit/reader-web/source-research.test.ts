import { h } from "preact";
import render from "preact-render-to-string";
import {
  IndependentReview,
  MechanicalChecks,
  TranslationNotes,
} from "../../../apps/reader-web/src/components/reader/GreekStudy";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  chapterResearchMatches,
  researchPhrases,
  translationNotesFor,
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
  it("uses unique recorded phrases to distinguish repeated English words without guessing either word occurrence", () => {
    const text =
      "servants of Christ Jesus, together with overseers and servants";
    const research: SourceResearch = {
      schema: "rbs-source-research/1",
      greek: [
        { slot: 4, text: "δοῦλοι" },
        { slot: 17, text: "σὺν" },
        { slot: 20, text: "διακόνοις" },
      ],
      greekDecisions: [{ ...decision, slots: [4, 17, 20] }],
      alignments: [
        { slot: 4, english: "servants" },
        { slot: 20, english: "servants" },
      ],
      choices: [
        {
          slot: 4,
          wording: "servants of Christ Jesus",
          alternative: "slaves of Christ Jesus",
          reason: "test",
        },
        {
          slot: 17,
          wording: "together with overseers and servants",
          alternative: "along with supervisors and deacons",
          reason: "test",
        },
      ],
    };
    expect(
      researchPhrases(text, research).map((x) => [
        text.slice(x.start, x.end),
        x.choiceSlot,
      ])
    ).toEqual([
      ["servants of Christ Jesus", 4],
      ["together with overseers and servants", 17],
    ]);
  });
  it("displays the first and final judgements and both arguments only for an adjudicated verse", () => {
    expect(render(h(IndependentReview, { research }))).toBe("");
    const assessment = {
      verdict: "uncertain",
      slots: [1],
      reason: "Original question remains.",
    };
    const record: SourceResearch = {
      ...research,
      adjudication: {
        reviewer: {
          model: "review-model",
          provider: "test",
          revision: "test-revision",
        },
        decisions: [
          {
            side: "required",
            item: 1,
            original: assessment,
            caseForConcern: "Argument about the disputed relation.",
            caseForReading: "Argument for the wording.",
            clarification: {
              previous: assessment,
              quote: "The tested English",
              caseForConcern: "Previously uncertain.",
              caseForReading:
                "The exact wording leaves both readings available.",
              reason: "Second check supports this wording.",
            },
            final: {
              ...assessment,
              verdict: "supported",
              reason: "The evidence supports this wording.",
            },
          },
        ],
      },
    };
    const html = render(h(IndependentReview, { research: record }));
    for (const value of [
      "The tested English",
      "Previously uncertain.",
      "Second check supports this wording.",
      "review-model",
      "test-revision",
      "Greek requirement 1",
      "Original question remains.",
      "Argument about the disputed relation.",
      "Argument for the wording.",
      "supported",
      "The evidence supports this wording.",
      "Παῦλος",
    ])
      expect(html).toContain(value);
  });
  it("shows a substantive note only when it identifies wording and real positions in this published verse", () => {
    const note = {
      wording: "Paul",
      alternative: "Paulus",
      note: "A note on the name.",
      slots: [1],
      reviewer: { provider: "test", model: "reviewer" },
    };
    const data = { ...research, translationNotes: [note] };
    expect(translationNotesFor(words, data)).toEqual([note]);
    expect(
      translationNotesFor(words, {
        ...research,
        translationNotes: [{ ...note, slots: [7] }],
      })
    ).toEqual([]);
    expect(translationNotesFor("A separate text", data)).toEqual([]);
    expect(translationNotesFor(words, research)).toEqual([]);
  });
  it("prints identical public note wording once while preserving both of the signed readback judgements", () => {
    const note = {
      wording: "Paul",
      alternative: "Paulus",
      note: "The source names a particular person.",
      slots: [1],
      reviewer: { provider: "test", model: "reader" },
    };
    const html = render(
      h(TranslationNotes, {
        research,
        notes: [
          {
            ...note,
            side: "observed",
            item: 2,
            textOnly: {
              verdict: "uncertain",
              slots: [1],
              reason: "The reader saw only one sense.",
            },
          },
          {
            ...note,
            note: "A second reviewer describes the same scope.",
            side: "required",
            item: 1,
            textOnly: {
              verdict: "uncertain",
              slots: [1],
              reason: "The source leaves two senses open.",
            },
          },
        ],
      })
    );
    expect(html.split(note.note)).toHaveLength(2);
    expect(html.split("Alternative reading")).toHaveLength(2);
    expect(html).toContain("A second reviewer describes the same scope.");
    expect(html).toContain("English observation 2");
    expect(html).toContain("Greek requirement 1");
    expect(html).toContain("The reader saw only one sense.");
    expect(html).toContain("The source leaves two senses open.");
  });
  it("retains a mechanical flag alongside the accepted wording and its source-based readback", () => {
    expect(render(h(MechanicalChecks, { research }))).toBe("");
    const html = render(
      h(MechanicalChecks, {
        research: {
          ...research,
          checkReview: [
            {
              kind: "candidate-addition",
              detail: "Original automated flag.",
              wording: "in full",
              slots: [1],
              side: "required",
              item: 2,
              reason: "The recorded Greek permits this wording.",
            },
          ],
        },
      })
    );
    for (const words of [
      "Original automated flag.",
      "in full",
      "Greek requirement 2",
      "The recorded Greek permits this wording.",
      "Παῦλος",
    ])
      expect(html).toContain(words);
  });
});
