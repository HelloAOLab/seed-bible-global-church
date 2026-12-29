import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { bibleRoutes } from "../../../apps/reader-a2a/src/routes/bible";
import {
  studyVerseCount,
  philippiansChapter,
  type StudyChapter,
} from "../../../lib/scripture/translationStudy";

const get = (chapter: string) =>
  bibleRoutes.request("/bible/studies/philippians-en-20261120/" + chapter);
const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");

describe("the dated English translation study", () => {
  it("serves all 104 unique Greek and English verses bound to their own draft and reader texts", async () => {
    let count = 0;
    for (const n of [1, 2, 3, 4]) {
      const response = await get(String(n));
      expect(response.status).toBe(200);
      const chapter = (await response.json()) as StudyChapter;
      expect(chapter.verses).toHaveLength(studyVerseCount(n));
      for (const [i, v] of chapter.verses.entries()) {
        expect(v.ref).toBe("Phil." + n + "." + (i + 1));
        expect(v.greek).toMatch(/\p{Script=Greek}/u);
        expect(v.draftSHA256).toBe(digest(v.draft));
        expect(v.readingSHA256).toBe(digest(v.reading));
        if (v.writingDecision)
          expect(v.writingDecision.englishSHA256).toBe(
            digest(v.writingDecision.english)
          );
        const proposal = v.sourceProposal;
        expect(proposal.run).toBeTruthy();
        for (const c of proposal.choices) {
          expect(
            proposal.text.normalize("NFKC").toLowerCase().replace(/[‘’]/g, "'")
          ).toContain(
            c.wording.normalize("NFKC").toLowerCase().replace(/[‘’]/g, "'")
          );
          expect(c.facts.length).toBeGreaterThan(0);
        }
        count++;
      }
    }
    expect(count).toBe(104);
  });
  it("retains source-backed agreement, observed revision exposure, and unanswered trials as distinct facts", async () => {
    const a = (await (await get("1")).json()) as StudyChapter;
    expect(a.verses[20]?.comparison.whole).toContain("BSB");
    expect(a.verses[20]?.note?.choice).toBe("gain");
    expect(a.verses[2]?.exposure[0]).toMatchObject({
      edition: "BSB",
      alreadyInDraft: true,
      retainedInFinal: true,
    });
    const b = (await (await get("3")).json()) as StudyChapter;
    const v = b.verses[19]!;
    expect(v.writingDecision?.sources).toHaveLength(2);
    expect(
      v.writingDecision?.sources.every(
        (s) => s.agentContribution && s.sha256.length === 64
      )
    ).toBe(true);
    expect(
      b.verses[20]!.sourceProposal.choices.some((c) => c.wording === "us")
    ).toBe(false);
    expect(v.experiment?.counts.some((c) => c.unanswered > 0)).toBe(true);
  });
  it("recognises the reader’s book IDs and rejects other books and invalid chapter paths", async () => {
    expect(
      ["PHP.1", "Phil.3", "Philippians.4"].map(philippiansChapter)
    ).toEqual([1, 3, 4]);
    expect(philippiansChapter("Phlm.1")).toBeNull();
    for (const invalid of ["0", "5", "1x", "01"])
      expect((await get(invalid)).status).toBe(404);
  });
});
