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
export interface SourceResearch {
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

export interface ResearchPhrase {
  start: number;
  end: number;
  decisions: number[];
}

/** Only a uniquely located English alignment attached to an assessed Greek slot can become a reader annotation. */
export function researchPhrases(
  text: string,
  research: SourceResearch
): ResearchPhrase[] {
  const phrases = new Map<string, ResearchPhrase>();
  const word = /[\p{L}\p{M}\p{N}_]/u;
  for (const { slot, english } of research.alignments) {
    if (!english || typeof english !== "string" || english.trim() !== english)
      continue;
    const decisions = research.greekDecisions.flatMap((d, i) =>
      d.slots.includes(slot) ? [i] : []
    );
    if (!decisions.length) continue;
    let start = -1;
    let count = 0;
    for (
      let i = text.indexOf(english);
      i >= 0;
      i = text.indexOf(english, i + 1)
    ) {
      const end = i + english.length;
      if (
        (word.test(english[0]!) && word.test(text[i - 1] ?? "")) ||
        (word.test(english[english.length - 1]!) && word.test(text[end] ?? ""))
      )
        continue;
      start = i;
      count++;
    }
    if (count !== 1) continue;
    const end = start + english.length;
    const key = start + "/" + end;
    const prior = phrases.get(key);
    if (prior)
      prior.decisions = [...new Set([...prior.decisions, ...decisions])];
    else phrases.set(key, { start, end, decisions });
  }
  const all = [...phrases.values()].sort(
    (a, b) => a.start - b.start || b.end - a.end
  );
  // Distinct overlapping spans cannot each be made an accurate tap target.
  const distinct = all.filter(
    (p) =>
      !all.some(
        (other) => p !== other && p.start < other.end && other.start < p.end
      )
  );
  for (const phrase of distinct)
    phrase.decisions.sort(
      (a, b) =>
        research.greekDecisions[a]!.slots.length -
        research.greekDecisions[b]!.slots.length
    );
  return distinct;
}
