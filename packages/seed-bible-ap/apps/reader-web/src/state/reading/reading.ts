// READING — ported from packages/seed-bible BibleReadingManager's core (docs/porting/BibleReadingManager.md): which
// translation, book and chapter is open, the chapter's content, the catalogue of translations and books, and
// next/previous. Text comes from the Bible API straight into the browser (the one permitted third party) and every
// chapter read is kept on the device, so a chapter read once reads again offline.
import { isRollingEdition } from "../../../../../lib/scripture/rollingEdition";
import { bookHasChapter } from "../../../../../lib/scripture/verseReferenceBounds";
import { batch, computed, signal } from "@preact/signals";
import type {
  FreeUseBibleAPI,
  Translation,
  TranslationBook,
  TranslationBookChapter,
  TranslationBooks,
} from "../../backend/bible";
import type { KeyValueStore } from "../../backend/offline/db";

export const DEFAULT_TRANSLATION = "BSB";
export const DEFAULT_BOOK = "JHN";
export const DEFAULT_CHAPTER = 1;

export interface ReadingApi {
  getAvailableTranslations: FreeUseBibleAPI["getAvailableTranslations"];
  getTranslationBooks: FreeUseBibleAPI["getTranslationBooks"];
  getTranslationBookChapter: FreeUseBibleAPI["getTranslationBookChapter"];
  getAudioTimings: FreeUseBibleAPI["getAudioTimings"];
  /** Today's verse of the day (the Bible API's dataset); absent in a test's canned API. */
  getVerseOfTheDay?: FreeUseBibleAPI["getVerseOfTheDay"];
}

export interface ReadingDeps {
  api: ReadingApi;
  chapters: KeyValueStore<unknown>;
  onChange?: (p: {
    translationId: string;
    bookId: string;
    chapterNumber: number;
  }) => void;
}

export const chapterKey = (t: string, b: string, c: number) =>
  `chapter:${t}/${b}/${c}`;
export const booksKey = (t: string) => `books:${t}`;

export function createReading(deps: ReadingDeps) {
  const translationId = signal(DEFAULT_TRANSLATION);
  const bookId = signal(DEFAULT_BOOK);
  const chapterNumber = signal(DEFAULT_CHAPTER);
  const chapterData = signal<TranslationBookChapter | null>(null);
  const translations = signal<Translation[]>([]);
  const books = signal<TranslationBook[]>([]);
  const loading = signal(false);
  const error = signal<string | null>(null);
  /** True when the open chapter came from the device because the API was out of reach. */
  const fromDevice = signal(false);
  /** Where the pane is scrolled in this chapter — the tab's, restored when the tab comes back (readerViewport.ts). */
  const scrollPosition = signal(0);
  /** A verse to bring into view once the chapter is on screen (a `?v=` link); cleared when done. */
  const scrollToVerse = signal<number | null>(null);
  let generation = 0;

  const chapterRef = computed(() => `${bookId.value}.${chapterNumber.value}`);
  const book = computed(
    () => books.value.find((b) => b.id === bookId.value) ?? null
  );
  const bookName = computed(
    () => chapterData.value?.book.name ?? book.value?.name ?? bookId.value
  );
  const translation = computed(
    () =>
      chapterData.value?.translation ??
      translations.value.find((t) => t.id === translationId.value) ??
      null
  );

  async function loadTranslations() {
    if (translations.value.length) return translations.value;
    try {
      const out = await deps.api.getAvailableTranslations();
      translations.value = out.translations;
      await deps.chapters.set("translations", out.translations);
    } catch {
      translations.value =
        ((await deps.chapters.get("translations")) as
          | Translation[]
          | undefined) ?? [];
    }
    return translations.value;
  }

  async function loadBooks(t: string) {
    try {
      const out = await deps.api.getTranslationBooks(t);
      await deps.chapters.set(booksKey(t), out);
      return out.books;
    } catch (e) {
      const cached = (await deps.chapters.get(booksKey(t))) as
        | TranslationBooks
        | undefined;
      if (cached) return cached.books;
      throw e;
    }
  }

  async function refreshBooks() {
    const t = translationId.value;
    if (!isRollingEdition(t)) return;
    const request = generation;
    const list = await loadBooks(t).catch(() => undefined);
    if (list && request === generation && translationId.value === t)
      books.value = list;
  }

  async function goTo(
    t: string,
    b: string,
    c: number,
    availableBooks?: TranslationBook[]
  ) {
    const gen = ++generation;
    // One change for whoever watches the position: a chapter opens at its top (a linked verse is asked for after
    // this returns), and the pane must never see the new chapter with the old offset.
    batch(() => {
      scrollPosition.value = 0;
      scrollToVerse.value = null;
      translationId.value = t;
      bookId.value = b;
      chapterNumber.value = c;
      loading.value = true;
      error.value = null;
    });
    deps.onChange?.({ translationId: t, bookId: b, chapterNumber: c });
    try {
      if (availableBooks) {
        books.value = availableBooks;
      } else if (
        !books.value.length ||
        books.value[0]?.id === undefined ||
        translation.value?.id !== t
      ) {
        const list = await loadBooks(t);
        if (gen !== generation) return;
        books.value = list;
      }
      let data: TranslationBookChapter;
      const early = peeked.get(chapterKey(t, b, c));
      if (early) {
        data = early;
        fromDevice.value = false;
      } else
        try {
          data = await deps.api.getTranslationBookChapter(t, b, c);
          fromDevice.value = false;
          await deps.chapters.set(chapterKey(t, b, c), data);
        } catch (e) {
          const cached = (await deps.chapters.get(chapterKey(t, b, c))) as
            | TranslationBookChapter
            | undefined;
          if (!cached) throw e;
          data = cached;
          fromDevice.value = true;
        }
      if (gen !== generation) return;
      chapterData.value = data;
    } catch (e) {
      if (gen !== generation) return;
      chapterData.value = null;
      error.value = e instanceof Error ? e.message : String(e);
    } finally {
      if (gen === generation) loading.value = false;
    }
  }

  const parseLink = (link: string | null) => {
    const m = link && /\/api\/([^/]+)\/([^/]+)\/(\d+)\.json$/.exec(link);
    return m
      ? {
          t: decodeURIComponent(m[1]!),
          b: decodeURIComponent(m[2]!),
          c: Number(m[3]),
        }
      : null;
  };

  /** The neighbouring chapters fetched ahead (the phone's swipe shows them sliding in), kept for the turn itself. */
  const peeked = new Map<string, TranslationBookChapter>();
  async function peek(
    direction: "next" | "prev"
  ): Promise<TranslationBookChapter | null> {
    const c = chapterData.value;
    const l = parseLink(
      (direction === "next"
        ? c?.nextChapterApiLink
        : c?.previousChapterApiLink) ?? null
    );
    if (!l) return null;
    const key = chapterKey(l.t, l.b, l.c);
    const hit = peeked.get(key);
    if (hit) return hit;
    let data: TranslationBookChapter | null;
    try {
      data = await deps.api.getTranslationBookChapter(l.t, l.b, l.c);
    } catch {
      data =
        ((await deps.chapters.get(key)) as
          | TranslationBookChapter
          | undefined) ?? null;
    }
    if (data) {
      if (peeked.size >= 4) peeked.delete(peeked.keys().next().value!);
      peeked.set(key, data);
    }
    return data;
  }

  async function next() {
    const n = parseLink(chapterData.value?.nextChapterApiLink ?? null);
    if (n) await goTo(n.t, n.b, n.c);
  }
  async function prev() {
    const p = parseLink(chapterData.value?.previousChapterApiLink ?? null);
    if (p) await goTo(p.t, p.b, p.c);
  }
  const hasNext = computed(() => !!chapterData.value?.nextChapterApiLink);
  const hasPrev = computed(() => !!chapterData.value?.previousChapterApiLink);

  async function setTranslation(t: string) {
    const selected = translations.value.find((item) => item.id === t);
    if (selected && selected.numberOfBooks < 66 && t !== translationId.value) {
      const request = ++generation;
      const list = await loadBooks(t).catch(() => undefined);
      if (request !== generation) return;
      const sameBook = list?.find((entry) => entry.id === bookId.value);
      const target = sameBook ?? list?.[0];
      if (target) {
        const first = target.firstChapterNumber ?? 1;
        const chapter = chapterNumber.value;
        const inRange = sameBook && bookHasChapter(target, chapter);
        await goTo(t, target.id, inRange ? chapter : first, list);
        return;
      }
    }
    await goTo(t, bookId.value, chapterNumber.value);
  }

  return {
    translationId,
    bookId,
    chapterNumber,
    chapterRef,
    chapterData,
    translations,
    books,
    book,
    bookName,
    translation,
    loading,
    error,
    fromDevice,
    scrollPosition,
    scrollToVerse,
    hasNext,
    hasPrev,
    goTo,
    peek,
    next,
    prev,
    setTranslation,
    loadTranslations,
    refreshBooks,
    retry: () => goTo(translationId.value, bookId.value, chapterNumber.value),
  };
}

export type Reading = ReturnType<typeof createReading>;
