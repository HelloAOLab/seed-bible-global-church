export interface ResearchWitness {
  key: string;
  quote: string;
  locator: string;
  source: string;
  licence?: string;
  attribution?: string;
  period?: string;
  role?: string;
  genre?: string;
  corpusScope?: string;
  possibleVerbalDependence?: boolean;
}
export interface GreekDecision {
  slots: number[];
  supported: string;
  open: string;
  preserve: string;
  witnesses: ResearchWitness[];
}
export interface ChoiceWriting {
  source: string;
  locator: string;
  quote: string;
  attribution?: string;
  role?: string;
  period?: string;
  licence?: string;
  stance?: string;
  contribution: string;
}
export interface RecordedChoice {
  writings?: ChoiceWriting[];
  slot: number;
  wording: string;
  alternative: string;
  reason: string;
}
interface Assessment {
  verdict: string;
  slots: number[];
  reason: string;
}
export interface TranslationNote {
  side?: "observed" | "required";
  item?: number;
  openQuote?: string;
  textOnly?: { verdict: string; reason: string; slots: number[] };
  reason?: string;
  wording: string;
  alternative: string;
  note: string;
  slots: number[];
  reviewer: { provider: string; model: string; revision?: string };
}
export interface SourceResearch {
  checkReview?: {
    kind: string;
    detail: string;
    wording: string;
    slots: number[];
    side: "required" | "observed";
    item: number;
    reason: string;
  }[];
  translationNotes?: TranslationNote[];
  adjudication?: {
    reviewer: { provider: string; model: string; revision?: string };
    decisions: {
      side: "observed" | "required";
      item: number;
      original: Assessment;
      clarification?: {
        previous: Assessment;
        quote: string;
        caseForConcern: string;
        caseForReading: string;
        reason: string;
      };
      caseForConcern: string;
      caseForReading: string;
      final: Assessment;
    }[];
  };
  choices?: RecordedChoice[];
  schema: "rbs-source-research/1";
  greek: { slot: number; text: string }[];
  greekDecisions: GreekDecision[];
  alignments: { slot: number; english: string }[];
  readback?: {
    observations: { quote: string; conveys: string }[];
    observed: {
      item: string | number;
      verdict: string;
      slots: number[];
      reason: string;
    }[];
    required: {
      item: string | number;
      verdict: string;
      slots: number[];
      reason: string;
    }[];
  };
  sourceLink?: {
    slots: number[];
    receipt: {
      key?: string;
      sha256?: string;
      reviewed: boolean;
      request: {
        question: string;
        decision?: string;
        anchor?: { language: string; quote: string; locator: string };
      };
      review?: { status: string; citations: number[]; reading?: string };
      witnesses: {
        source: string;
        locator: string;
        language: string;
        quote: string;
        revision?: string;
        role: string;
        attribution?: string;
      }[];
    };
  };
}
interface ResearchVerse {
  verse: number;
  osis: string;
  text: string;
  interpretation: {
    sourceProposal?: { textDigest: string; sourceResearch?: SourceResearch };
  };
}
async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value)
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
}
export async function chapterResearchMatches(
  verses: readonly ResearchVerse[],
  chapter: string,
  signedHash?: string
): Promise<boolean> {
  if (!signedHash || !/^[a-f0-9]{64}$/.test(signedHash)) return false;
  const seen = new Set<number>();
  const rows = [];
  for (const verse of [...verses].sort((a, b) => a.verse - b.verse)) {
    const proposal = verse.interpretation.sourceProposal;
    const research = proposal?.sourceResearch;
    if (!research || !proposal) continue;
    if (
      research.schema !== "rbs-source-research/1" ||
      !Array.isArray(research.greek) ||
      !Array.isArray(research.greekDecisions) ||
      !Array.isArray(research.alignments)
    )
      return false;
    if (
      !Number.isSafeInteger(verse.verse) ||
      verse.verse < 1 ||
      seen.has(verse.verse) ||
      verse.osis !== `${chapter}.${verse.verse}`
    )
      return false;
    if (
      typeof verse.text !== "string" ||
      proposal.textDigest !== "0x" + (await sha256(JSON.stringify(verse.text)))
    )
      return false;
    seen.add(verse.verse);
    rows.push({
      osis: verse.osis,
      textDigest: proposal.textDigest,
      sourceResearch: research,
    });
  }
  const canonical = JSON.stringify(rows, (_key, value) => {
    if (!value || typeof value !== "object" || Array.isArray(value))
      return value;
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, value[key]])
    );
  });
  return rows.length > 0 && (await sha256(canonical)) === signedHash;
}

/** A signed note can be shown only on the frozen wording and positions its reviewer identified. */
export function translationNotesFor(
  text: string,
  research: SourceResearch
): TranslationNote[] {
  if (!Array.isArray(research.translationNotes)) return [];
  return research.translationNotes.filter(
    (n) =>
      typeof n?.wording === "string" &&
      n.wording.trim() &&
      text.includes(n.wording) &&
      typeof n.alternative === "string" &&
      n.alternative.trim() &&
      typeof n.note === "string" &&
      n.note.trim() &&
      Array.isArray(n.slots) &&
      n.slots.length &&
      n.slots.every((s) => research.greek.some((w) => w.slot === s)) &&
      typeof n.reviewer?.model === "string" &&
      n.reviewer.model.trim() &&
      typeof n.reviewer.provider === "string" &&
      n.reviewer.provider.trim()
  );
}

export interface ResearchPhrase {
  start: number;
  end: number;
  decisions: number[];
  choiceSlot?: number;
}

const word = /[\p{L}\p{M}\p{N}_]/u;
function uniqueSpan(text: string, english: string) {
  if (!english || typeof english !== "string" || english.trim() !== english)
    return null;
  let match;
  for (
    let start = text.indexOf(english);
    start >= 0;
    start = text.indexOf(english, start + 1)
  ) {
    const end = start + english.length;
    if (
      (word.test(english[0]!) && word.test(text[start - 1] ?? "")) ||
      (word.test(english[english.length - 1]!) && word.test(text[end] ?? ""))
    )
      continue;
    if (match) return null;
    match = { start, end };
  }
  return match;
}
const overlaps = (a: ResearchPhrase, b: ResearchPhrase) =>
  a.start < b.end && b.start < a.end;

/** A unique published phrase can identify a whole decision even when individual English words recur elsewhere. */
export function researchPhrases(
  text: string,
  research: SourceResearch
): ResearchPhrase[] {
  const phrases = new Map<string, ResearchPhrase>();
  const decisionsAt = (slot: number) =>
    research.greekDecisions.flatMap((d, i) =>
      d.slots.includes(slot) ? [i] : []
    );
  for (const { slot, english } of research.alignments) {
    const range = uniqueSpan(text, english),
      decisions = decisionsAt(slot);
    if (!range || !decisions.length) continue;
    const key = range.start + "/" + range.end,
      prior = phrases.get(key);
    if (prior)
      prior.decisions = [...new Set([...prior.decisions, ...decisions])];
    else phrases.set(key, { ...range, decisions });
  }
  const aligned = [...phrases.values()];
  const choices: ResearchPhrase[] = [];
  for (const choice of research.choices ?? []) {
    const range = uniqueSpan(text, choice.wording);
    if (range && research.greek.some((w) => w.slot === choice.slot))
      choices.push({
        ...range,
        decisions: decisionsAt(choice.slot),
        choiceSlot: choice.slot,
      });
  }
  const distinct = (items: ResearchPhrase[]) =>
    items.filter(
      (p) => !items.some((other) => other !== p && overlaps(p, other))
    );
  const markedChoices = distinct(choices);
  const marked = [
    ...markedChoices,
    ...distinct(aligned.filter((p) => !choices.some((c) => overlaps(c, p)))),
  ];
  for (const phrase of marked)
    phrase.decisions.sort(
      (a, b) =>
        research.greekDecisions[a]!.slots.length -
        research.greekDecisions[b]!.slots.length
    );
  return marked.sort((a, b) => a.start - b.start);
}
