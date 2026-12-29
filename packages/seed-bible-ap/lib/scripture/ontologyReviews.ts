export interface OntologyReview {
  questionId: string;
  optionId: string;
  question?: string;
  reading?: string;
  verdict: string;
  reviewedBy: {
    model: string;
    effort?: string;
    method?: string;
    receiptSHA256: string;
    batchSHA256: string;
    optionId: string;
  };
}

interface ReviewVerse {
  osis: string;
  verse: number;
  text: string;
  interpretation: {
    sourceProposal?: { textDigest: string; ontologyReviews?: OntologyReview[] };
  };
}

async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value)
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0")
  ).join("");
}

/** Mirrors the signed RBS-1 chapter manifest: numeric verse order, original option order, sorted object keys, UTF-8. */
export async function chapterReviewsMatch(
  verses: readonly ReviewVerse[],
  chapter: string,
  signedHash: string | undefined
): Promise<boolean> {
  if (!signedHash || !/^[a-f0-9]{64}$/.test(signedHash)) return false;
  const rows: Array<[string, string, OntologyReview[]]> = [];
  const seen = new Set<string>();
  for (const v of [...verses].sort((a, b) => a.verse - b.verse)) {
    const source = v.interpretation.sourceProposal;
    if (!source?.ontologyReviews?.length) continue;
    if (
      !Array.isArray(source.ontologyReviews) ||
      !Number.isSafeInteger(v.verse) ||
      v.verse < 1
    )
      return false;
    if (
      v.osis !== `${chapter}.${v.verse}` ||
      seen.has(v.osis) ||
      typeof v.text !== "string"
    )
      return false;
    if (source.textDigest !== "0x" + (await sha256(JSON.stringify(v.text))))
      return false;
    seen.add(v.osis);
    const options = new Set<string>();
    for (const row of source.ontologyReviews) {
      const by = row?.reviewedBy;
      if (!by) return false;
      const fields = [
        row.questionId,
        row.optionId,
        row.verdict,
        by.model,
        by.optionId,
      ];
      const optional = [row.question, row.reading, by.effort, by.method].filter(
        (v) => v !== undefined
      );
      if ([...fields, ...optional].some((v) => typeof v !== "string" || !v))
        return false;
      if (
        !/^[a-f0-9]{64}$/.test(by.receiptSHA256) ||
        !/^[a-f0-9]{64}$/.test(by.batchSHA256)
      )
        return false;
      const key = JSON.stringify([row.questionId, row.optionId]);
      if (options.has(key)) return false;
      options.add(key);
    }
    rows.push([v.osis, source.textDigest, source.ontologyReviews]);
  }
  const canonical = JSON.stringify(rows, (_key, value) => {
    if (!value || typeof value !== "object" || Array.isArray(value))
      return value;
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, value[k]])
    );
  });
  return rows.length > 0 && (await sha256(canonical)) === signedHash;
}
