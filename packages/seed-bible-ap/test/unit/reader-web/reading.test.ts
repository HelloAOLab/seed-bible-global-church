// Reading state over a fake Bible API: the chapter opens, next/previous follow the API's links, and a chapter
// read once is served from the device when the API is gone.
import { describe, expect, it } from "vitest";
import { memoryStores } from "../../../apps/reader-web/src/backend/offline/db";
import {
  createReading,
  type ReadingApi,
} from "../../../apps/reader-web/src/state/reading/reading";
import {
  parseRoute,
  routeOf,
} from "../../../apps/reader-web/src/state/reading/route";
import type { TranslationBookChapter } from "../../../apps/reader-web/src/backend/bible";

const translation = {
  id: "BSB",
  name: "Berean Standard Bible",
  englishName: "Berean Standard Bible",
  shortName: "BSB",
  website: "",
  licenseUrl: "",
  language: "eng",
  textDirection: "ltr",
  availableFormats: [],
  listOfBooksApiLink: "",
  numberOfBooks: 66,
  totalNumberOfChapters: 1189,
  totalNumberOfVerses: 0,
} as unknown as TranslationBookChapter["translation"];

const book = {
  id: "JHN",
  name: "John",
  commonName: "John",
  title: null,
  order: 43,
  numberOfChapters: 21,
  firstChapterApiLink: "/api/BSB/JHN/1.json",
  lastChapterApiLink: "/api/BSB/JHN/21.json",
  totalNumberOfVerses: 879,
} as unknown as TranslationBookChapter["book"];

function chapter(n: number): TranslationBookChapter {
  return {
    translation,
    book,
    thisChapterLink: `/api/BSB/JHN/${n}.json`,
    thisChapterAudioLinks: {},
    thisChapterAudioTimings: {},
    nextChapterApiLink: n < 21 ? `/api/BSB/JHN/${n + 1}.json` : null,
    nextChapterAudioLinks: {},
    previousChapterApiLink: n > 1 ? `/api/BSB/JHN/${n - 1}.json` : null,
    previousChapterAudioLinks: {},
    numberOfVerses: 1,
    chapter: {
      number: n,
      content: [
        { type: "verse", number: 1, content: [`Chapter ${n} verse 1`] },
      ],
      footnotes: [],
    },
  } as unknown as TranslationBookChapter;
}

function fakeApi(down = { value: false }): ReadingApi {
  const fail = () => {
    if (down.value) throw new Error("fetch failed");
  };
  return {
    getAvailableTranslations: async () => {
      fail();
      return { translations: [translation] };
    },
    getTranslationBooks: async () => {
      fail();
      return { translation, books: [book] };
    },
    getTranslationBookChapter: async (_t, _b, c) => {
      fail();
      return chapter(Number(c));
    },
    getAudioTimings: async () => {
      throw new Error("no audio in this fake");
    },
  };
}

describe("reading", () => {
  it("opens a chapter and follows next and previous", async () => {
    const changes: string[] = [];
    const r = createReading({
      api: fakeApi(),
      chapters: memoryStores().chapters,
      onChange: (p) => changes.push(routeOf(p)),
    });
    await r.goTo("BSB", "JHN", 3);
    expect(r.chapterData.value?.chapter.number).toBe(3);
    expect(r.bookName.value).toBe("John");
    expect(r.chapterRef.value).toBe("JHN.3");
    await r.next();
    expect(r.chapterNumber.value).toBe(4);
    await r.prev();
    await r.prev();
    expect(r.chapterNumber.value).toBe(2);
    expect(changes).toEqual([
      "/en/BSB/john/3",
      "/en/BSB/john/4",
      "/en/BSB/john/3",
      "/en/BSB/john/2",
    ]);
    expect(r.hasPrev.value).toBe(true);
  });

  it("serves a chapter read before from the device when the API is down, and errors on one never read", async () => {
    const down = { value: false };
    const chapters = memoryStores().chapters;
    const r = createReading({ api: fakeApi(down), chapters });
    await r.goTo("BSB", "JHN", 3);
    expect(r.fromDevice.value).toBe(false);
    down.value = true;
    await r.goTo("BSB", "JHN", 3);
    expect(r.chapterData.value?.chapter.number).toBe(3);
    expect(r.fromDevice.value).toBe(true);
    expect(r.error.value).toBeNull();
    await r.goTo("BSB", "JHN", 4);
    expect(r.chapterData.value).toBeNull();
    expect(r.error.value).toMatch(/fetch failed/);
  });

  it("the last navigation wins when two overlap", async () => {
    const r = createReading({
      api: fakeApi(),
      chapters: memoryStores().chapters,
    });
    const p1 = r.goTo("BSB", "JHN", 5);
    const p2 = r.goTo("BSB", "JHN", 9);
    await Promise.all([p1, p2]);
    expect(r.chapterData.value?.chapter.number).toBe(9);
    expect(r.loading.value).toBe(false);
  });

  it("parses and prints the chapter route", () => {
    expect(parseRoute("/read/BSB/jhn/3")).toEqual({
      translationId: "BSB",
      bookId: "JHN",
      chapterNumber: 3,
    });
    expect(parseRoute("/")).toBeNull();
    expect(
      routeOf({ translationId: "BSB", bookId: "1JN", chapterNumber: 2 })
    ).toBe("/en/BSB/1-john/2");
  });
});

it("switches to the first available chapter of a partial Bible and preserves a shared chapter", async () => {
  const api = fakeApi();
  const partial = { ...translation, id: "rbs-1", numberOfBooks: 1 };
  const phil = {
    ...book,
    id: "PHP",
    firstChapterNumber: 1,
    lastChapterNumber: 4,
    numberOfChapters: 4,
  };
  api.getAvailableTranslations = async () => ({
    translations: [translation, partial],
  });
  api.getTranslationBooks = async (t) =>
    t === "rbs-1"
      ? { translation: partial, books: [phil] }
      : { translation, books: [book, phil] };
  api.getTranslationBookChapter = async (t, b, c) => ({
    ...chapter(Number(c)),
    translation: t === "rbs-1" ? partial : translation,
    book: b === "PHP" ? phil : book,
  });
  const r = createReading({ api, chapters: memoryStores().chapters });
  await r.loadTranslations();
  await r.goTo("BSB", "JHN", 3);
  await r.setTranslation("rbs-1");
  expect(r.chapterRef.value).toBe("PHP.1");
  await r.goTo("BSB", "PHP", 3);
  await r.setTranslation("rbs-1");
  expect(r.chapterRef.value).toBe("PHP.3");
});

it("reopens the rolling picker at the same verse and retains its last list offline", async () => {
  const api = fakeApi();
  const partial = { ...translation, id: "rbs-1" };
  const phil = { ...book, id: "PHP" };
  let books = [phil];
  let offline = false;
  api.getTranslationBooks = async () => {
    if (offline) throw new Error("offline");
    return { translation: partial, books };
  };
  const reading = createReading({ api, chapters: memoryStores().chapters });
  await reading.goTo("rbs-1", "PHP", 3);
  expect(reading.books.value.map((b) => b.id)).toEqual(["PHP"]);
  books = [book, phil];
  await reading.refreshBooks();
  expect(reading.books.value.map((b) => b.id)).toEqual(["JHN", "PHP"]);
  offline = true;
  await reading.refreshBooks();
  expect(reading.books.value).toEqual(books);
  expect(reading.chapterRef.value).toBe("PHP.3");
});

it("an old server-rendered book list cannot pin an open reader to one release", async () => {
  const { FreeUseBibleAPI } =
    await import("../../../apps/reader-web/src/backend/bible");
  const api = new FreeUseBibleAPI("https://reader.test/bible/");
  const url = "https://reader.test/bible/api/rbs-1/books.json?view=current";
  api.seedResponseCache({ [url]: { books: [{ id: "PHP" }] } });
  const oldFetch = globalThis.fetch;
  let count = 0;
  try {
    globalThis.fetch = async (input, options) => {
      count++;
      expect(String(input)).toBe(url);
      expect(options?.cache).toBe("no-store");
      return Response.json({ books: [{ id: "JHN" }, { id: "PHP" }] });
    };
    for (let i = 0; i < 2; i++) {
      const [a, b] = await Promise.all([
        api.getTranslationBooks("rbs-1"),
        api.getTranslationBooks("rbs-1"),
      ]);
      expect(a.books.map((book) => book.id)).toEqual(["JHN", "PHP"]);
      expect(b).toEqual(a);
    }
    expect(count).toBe(2);
  } finally {
    globalThis.fetch = oldFetch;
  }
});
