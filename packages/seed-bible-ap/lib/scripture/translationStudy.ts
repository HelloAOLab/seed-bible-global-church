import { getChapterVerseCount } from "./bookChapterVerseCounts";

export function philippiansChapter(ref: string): number | null {
  const m = /^(?:PHP|Phil|Philippians)\.([1-4])$/i.exec(ref);
  return m ? Number(m[1]) : null;
}

export function studyVerseCount(chapter: number): number {
  return getChapterVerseCount("PHP", chapter) ?? 0;
}

interface WordingMeasure {
  whole: string[];
  words: number;
  phrase: string;
  edition: string;
}
interface WritingSource {
  title: string;
  period: string;
  quote: string;
  locator: string;
  url: string;
  licence: string;
  attribution: string;
  sha256: string;
  contribution: string;
  agentContribution?: string;
}
interface StudyTrial {
  series: string;
  condition: string;
  followed: number;
  reverted: number;
  unanswered: number;
}
export interface StudyVerse {
  ref: string;
  number: number;
  greek: string;
  reading: string;
  draft: string;
  readingSHA256: string;
  draftSHA256: string;
  decisionId: string;
  graphRevision: string;
  comparison: WordingMeasure;
  draftComparison: WordingMeasure;
  revisionCalls: number;
  exposure: Array<{
    quote: string;
    edition: string;
    alreadyInDraft: boolean;
    retainedInFinal: boolean;
  }>;
  note?: {
    question: string;
    choice: string;
    alternative: string;
    reason: string;
    stage: string;
  };
  experiment?: {
    originalGreek: string;
    changedGreek: string;
    originalMeaning: string;
    changedMeaning: string;
    counts: StudyTrial[];
  };
  sourceProposal: {
    text: string;
    textDigest: string;
    packetDigest: string;
    run: string;
    decisionId: string;
    status: string;
    pending: number;
    findings: Array<{ kind: string; detail: string }>;
    choices: Array<{
      word: string;
      slot: number;
      wording: string;
      alternative: string;
      reason: string;
      facts: Array<{
        id: string;
        kind: string;
        status: string;
        sourceWord: string;
      }>;
      writings: WritingSource[];
    }>;
  };
  nativeStudy?: {
    recheck: { original: string; changed: string; status: string; run: string };
    canonical: string;
    status: string;
    matched: string[];
    canonicalRun: string;
    pairedBase: string;
    changed: string;
    changedStatus: string;
    changedRun: string;
    finding: string;
  };
  writingDecision?: {
    wording: string;
    alternative: string;
    english: string;
    englishSHA256: string;
    packetDigest: string;
    run: string;
    facts: string[];
    assessment: string;
    sources: WritingSource[];
  };
}
export interface StudyChapter {
  chapter: number;
  edition: string;
  sourceEdition: string;
  verses: StudyVerse[];
}
