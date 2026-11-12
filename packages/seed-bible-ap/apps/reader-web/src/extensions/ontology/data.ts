// THE EXPLORER'S DATA: the verse's dossier, asked of the scripture agent through this reader's agent (`/bible/api/dossier/
// <OSIS>.json` → its `verse-dossier` skill), and the ontology's terms and A-box cards, built from the skills repo's Turtle
// into this app's own static files (scripts/build-ontology-terms.py → /ontology/). Kept on the device once read.
import { CANON_66 } from "@seed/locus";
import { BIBLE_API_ENDPOINT } from "../../backend/bible";
import type { AboxCard, Dossier, Terms } from "./model";

const ORIGIN = BIBLE_API_ENDPOINT.replace(/\/$/, "");
type Cache = {
  get: (k: string) => Promise<unknown>;
  set: (k: string, v: unknown) => Promise<void>;
};

/** `MAT.1` + 1 → `Matt.1.1`; null for a book outside the 66. */
export function osisOf(chapterRef: string, verse: number): string | null {
  const [usfm, ch] = chapterRef.split(".");
  const book = CANON_66.find((b) => b[0] === usfm);
  return book && ch ? `${book[1]}.${Number(ch)}.${verse}` : null;
}

export async function loadDossier(
  osis: string,
  cache: Cache,
  fetchImpl: typeof fetch = fetch
): Promise<Dossier | null> {
  const key = `ontology:dossier:${osis}`;
  const hit = (await cache.get(key)) as Dossier | null | undefined;
  if (hit) return hit;
  const res = await fetchImpl(`${ORIGIN}/api/dossier/${osis}.json`);
  if (!res.ok) return null;
  const body = (await res.json()) as Dossier;
  if (!body || !Array.isArray(body.items)) return null;
  await cache.set(key, body);
  return body;
}

let terms: Promise<Terms | null> | null = null;
export function loadTerms(
  fetchImpl: typeof fetch = fetch
): Promise<Terms | null> {
  terms ??= fetchImpl("/ontology/terms.json")
    .then((r) => (r.ok ? (r.json() as Promise<Terms>) : null))
    .catch(() => null);
  return terms;
}

const shards = new Map<string, Promise<Record<string, AboxCard>>>();
async function sha1hex2(s: string) {
  const d = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s));
  return [...new Uint8Array(d)][0]!.toString(16).padStart(2, "0");
}
/** The A-box cards for these CURIEs (people, places, groups), from the shards they live in. */
export async function loadCards(
  curies: string[],
  fetchImpl: typeof fetch = fetch
): Promise<Record<string, AboxCard>> {
  const out: Record<string, AboxCard> = {};
  await Promise.all(
    curies.map(async (c) => {
      const k = await sha1hex2(c);
      if (!shards.has(k))
        shards.set(
          k,
          fetchImpl(`/ontology/abox/${k}.json`)
            .then((r) => (r.ok ? r.json() : {}))
            .catch(() => ({}))
        );
      const card = (await shards.get(k)!)[c];
      if (card) out[c] = card;
    })
  );
  return out;
}
