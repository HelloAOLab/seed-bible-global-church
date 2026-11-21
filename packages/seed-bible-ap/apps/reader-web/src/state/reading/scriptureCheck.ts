// THE SCRIPTURE ON SCREEN, CHECKED HERE (lib/scripture/verify.ts): for a chapter the scripture content service served,
// its verses' words against their commitments, each commitment's proof against the translation's corpus root, and that
// root against the attestation scripture-resolver.svc signed for the translation. Per chapter, kept in memory: a
// chapter is checked once, whichever pane shows it. One translation's attestation is fetched and checked once.
// A chapter with no `verification` (a copy taken from a whole-translation download, or a source that does not commit
// its text) is "not checked", said so — never shown as verified.
import { signal, type Signal } from "@preact/signals";
import {
  checkAttestation,
  checkChapterText,
  type AttestationCheck,
  type ChapterProofs,
  type ChapterVerification,
  type TranslationVerification,
  type VerseCheck,
} from "@seed/scripture/verify";
import { BIBLE_API_ENDPOINT } from "../../backend/bible";

const viteEnv = (
  import.meta as unknown as { env?: Record<string, string | undefined> }
).env;
// Faithnet re-created scripture-resolver.svc for generation 4. The prior ten signed releases
// remain verifiable under their published roots when readers open an older edition or cached copy.
const CURRENT_AGENT = "0xbbca45e426d95c46fcccac0185c8245d9c420dc5";
const PREVIOUS_AGENT = "0x3064d88922223881b206dcab68b992b9b2ba90b2";
const previousRoots: Readonly<Record<string, string>> = {
  BSB: "0x5917e6442331b56cac9c740bf20bed2b9f26d51787c1d7c4e60e487e467ccb2b",
  ENGWEBP: "0xc11f9d8430bc4724a6ed6cb33c4a83a14e8f7ac9323230d6f14644b8ba923f14",
  eng_asv: "0xae3995d4d2e63ebfdbf066ce544d1b83d6086db00739b0952ae33b1665412b94",
  eng_kjv: "0x6c865ca54d9240b063ecae89e3580b17443f3d15d76342441ad480e07db50258",
  rbs: "0x8129d8aea93abc2dc2c70c1c3965aca079029a492a2395eec72b04934cffb979",
  "rbs-es-419":
    "0xec17489002d0764cbf5c004c33925ed7b626397edcdbc93c5b1734e029775828",
  "rbs-kbq-pilot":
    "0xe43670241b58c445f9637dfc57dc5bd528f5298d6d82b6e88979d83470d2d059",
  "rbs-mne":
    "0xa603a37f24e23585214280df9ca0fe817217f03122f704fb91c0f333de47672d",
  spa_blm: "0xeb93c1ef431b52dcecab908055b2fd17e4f46b06d4a0f416b56fac6563cbe1e8",
  spa_r09: "0xe5649f83c8055307ad5a51c04f074b43b94a71ff5d3d7492f107769dd425e435",
};
export const SCRIPTURE_AGENT_SA = (
  viteEnv?.["VITE_SCRIPTURE_AGENT_SA"] ?? CURRENT_AGENT
).toLowerCase();

export function checkScriptureAttestation(
  document: TranslationVerification,
  translationId: string,
  corpusRoot: string,
  configuredAgent: string
) {
  const claimed =
    document.attestation?.proof?.delegatingSigner?.delegatorIssuer?.toLowerCase();
  const archived =
    configuredAgent === CURRENT_AGENT &&
    claimed === PREVIOUS_AGENT &&
    previousRoots[translationId] === corpusRoot;
  return checkAttestation(document, {
    agentSa: archived ? PREVIOUS_AGENT : configuredAgent,
    translationId,
    corpusRoot,
  });
}

export const RETRY_MS = 30_000;

export interface TranslationSummary {
  translationId: string;
  release: string;
  receivedAt: string;
  source: string;
  license: unknown;
  licenseUrl: string | null;
  website: string | null;
  corpusRoot: string;
  verseCount: number;
  attestation: AttestationCheck;
}
export type ChapterCheck =
  | { status: "checking" }
  | {
      status: "verified" | "differs" | "unattested";
      verses: Record<string, VerseCheck>;
      /** Verses whose words do not match, or are not in the corpus. */
      problems: string[];
      checked: number;
      translation: TranslationSummary;
    }
  | { status: "not-checked"; reason: "no-verification" | "unreachable" };

interface ChapterLike {
  translation: { id: string };
  book: { id: string };
  chapter: {
    number: number;
    content: ReadonlyArray<{
      type: string;
      number?: number;
      content?: never[];
    }>;
  };
  verification?: ChapterVerification;
}

export function createScriptureCheck(
  deps: {
    fetchImpl?: typeof fetch;
    endpoint?: string;
    agentSa?: string;
  } = {}
) {
  const fetchImpl =
    deps.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const endpoint = deps.endpoint ?? BIBLE_API_ENDPOINT;
  const agentSa = (deps.agentSa ?? SCRIPTURE_AGENT_SA).toLowerCase();
  const results = new Map<string, Signal<ChapterCheck>>();
  /** Unreachable is not a verdict: a later look tries again, at most every RETRY_MS (never a render-time loop). */
  const failedAt = new Map<string, number>();
  const translations = new Map<string, Promise<TranslationVerification>>();

  // A link the service gave is an absolute path on its host; anything else is relative to the endpoint.
  const getJson = async <T>(path: string): Promise<T> => {
    const res = await fetchImpl(new URL(path, endpoint).href);
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    return (await res.json()) as T;
  };
  const translationOf = (id: string, fresh = false) => {
    let p = fresh ? undefined : translations.get(id);
    if (!p) {
      // `fresh` asks past every cache (the page's, the service worker's, the edge's): a translation re-signed by the
      // scripture agent must not be judged on a copy kept from before
      p = getJson<TranslationVerification>(
        `api/${encodeURIComponent(id)}/verification.json${fresh ? `?fresh=${Date.now()}` : ""}`
      );
      translations.set(id, p);
      p.catch(() => translations.delete(id));
    }
    return p;
  };

  async function run(c: ChapterLike, out: Signal<ChapterCheck>) {
    const v = c.verification;
    if (!v) {
      out.value = { status: "not-checked", reason: "no-verification" };
      return;
    }
    try {
      // The proofs arrive with the chapter (the scripture agent's read-chapter, includeProofs); else they are asked for.
      const [proofs, first] = await Promise.all([
        v.proofs
          ? { corpusRoot: v.corpusRoot, verses: v.proofs }
          : getJson<ChapterProofs>(v.proofsLink),
        translationOf(c.translation.id),
      ]);
      let tv = first;
      const verses = checkChapterText(c.chapter.content, v, proofs);
      const verify = (document: TranslationVerification) =>
        checkScriptureAttestation(
          document,
          c.translation.id,
          v.corpusRoot,
          agentSa
        );
      let attestation = await verify(tv);
      // "Not attested" is a verdict, so it is never given on a kept copy: ask the agent once more, fresh
      if (!attestation.ok) {
        tv = await translationOf(c.translation.id, true);
        attestation = await verify(tv);
      }
      const problems = Object.entries(verses)
        .filter(([, s]) => s === "text-differs" || s === "not-in-corpus")
        .map(([n]) => n);
      out.value = {
        status: problems.length
          ? "differs"
          : attestation.ok
            ? "verified"
            : "unattested",
        verses,
        problems,
        checked: Object.values(verses).filter((s) => s === "verified").length,
        translation: {
          translationId: tv.translationId,
          release: tv.provenance.catalogSha256,
          receivedAt: tv.provenance.receivedAt,
          source: tv.provenance.source,
          license: tv.provenance.license,
          licenseUrl: tv.provenance.licenseUrl,
          website: tv.provenance.website,
          corpusRoot: tv.corpus.root,
          verseCount: tv.corpus.leafCount,
          attestation,
        },
      };
    } catch {
      out.value = { status: "not-checked", reason: "unreachable" };
      failedAt.set(keyOf(c), Date.now());
    }
  }

  const keyOf = (c: ChapterLike) =>
    `${c.translation.id}/${c.book.id}/${c.chapter.number}`;

  return {
    /** The check of this chapter — started on first ask, then kept. */
    of(c: ChapterLike | null | undefined): ChapterCheck | null {
      if (!c) return null;
      const key = keyOf(c);
      let s = results.get(key);
      if (!s) {
        s = signal<ChapterCheck>({ status: "checking" });
        results.set(key, s);
        void run(c, s);
      } else if ((failedAt.get(key) ?? Infinity) + RETRY_MS < Date.now()) {
        failedAt.delete(key);
        const again = s;
        queueMicrotask(() => {
          again.value = { status: "checking" };
          void run(c, again);
        });
      }
      return s.value;
    },
  };
}

export type ScriptureCheck = ReturnType<typeof createScriptureCheck>;
