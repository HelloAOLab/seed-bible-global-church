// THE READER — the desktop shell of packages/seed-bible's BibleReader (header with the tappable book · chapter
// title and the translation button, and at its end the old reader's chapter actions: ☆ Save chapter, Bookmark,
// Discover, Share and an orange Listen; the chapter column, the footnote modal, the skeleton and error states), over
// the ported state. One instance per pane, on that tab's reading state; selection, the toolbars and the panes
// follow the selected tab.
import { StarIcon, InfoSettingsIcon } from "../chrome/seedIcons";
import { friendNotesByVerse } from "../../state/social/friendNotes";
import { sharedRefOf } from "../../state/social/sharedPage";
import type { Offering } from "../../state/social/discover";
import { DiscoverPanel } from "../social/DiscoverPanel";
import { PresenceGutter, colorOf } from "../sessions/PresenceGutter";
import { ScriptureCheckBadge, verseCheckTitle } from "./ScriptureCheck";
import { useEffect, useRef, useState } from "preact/hooks";
import type { ChapterVerse, TranslationBookChapter } from "../../backend/bible";
import type { ReaderState } from "../../state";
import type { Reading } from "../../state/reading/reading";
import { useI18n } from "../../i18n";
import {
  renderChapterContent,
  type ChapterContentOptions,
} from "./chapterContent";
import { forwardRef } from "preact/compat";
import { useGreekStudy } from "./GreekStudy";
import { ChapterColumn } from "./ChapterColumn";
import { ReferenceText } from "./ReferenceText";
import { PlanBelongs } from "../library/PlanBelongs";
import { cueStyle, type CueMark } from "../../state/reading/offscreenCues";
import { attachReaderViewport, pageScrolls } from "./readerViewport";
import { routeOf } from "../../state/reading/route";
import { defaultTranslationFor } from "../../state/reading/defaultTranslation";
import { openSavePicker } from "../records/SavePicker";
import { BookmarkStackIcon, bookmarkButtonLabel } from "../records/Bookmarks";
import { SessionPeopleStack } from "../sessions/SessionPeopleStack";

interface SelectedFootnote {
  noteId: number;
  verse: ChapterVerse | null;
}

export function BibleReader({
  state,
  reading,
  active = true,
}: {
  state: ReaderState;
  reading: Reading;
  active?: boolean;
}) {
  const { t, language } = useI18n();
  const { settings, ui, selection } = state;
  const chapter = reading.chapterData.value;
  const chapterRef = reading.chapterRef.value;
  const study = useGreekStudy(
    chapter,
    state.stores.chapters,
    !reading.loading.value &&
      ((active && !ui.embed.value) ||
        Boolean(chapter?.chapter.translationNoteVerses?.length))
  );
  // An embed is someone else's page: the visitor's own highlights and notes are not drawn on it.
  const highlights = ui.embed.value
    ? []
    : state.highlights.forChapter(chapterRef).value;
  const notes = ui.embed.value
    ? []
    : state.annotations.forChapter(chapterRef).value;
  // Friends' published notes on this chapter, marked at their verses (asked for only when there are friends).
  const friendSet = new Set(
    state.today.friends.value.map((f) => f.contact.toLowerCase())
  );
  const friendNotes =
    ui.embed.value || !state.session.value || !friendSet.size
      ? new Map<number, Offering[]>()
      : friendNotesByVerse(
          chapterRef,
          state.discover.forChapter(chapterRef).value?.offerings ?? [],
          friendSet
        );
  const friendName = (o: Offering) => {
    const a = (o.owner || o.shelf).toLowerCase();
    return (
      state.today.profiles.value[a]?.displayName ??
      state.today.friends.value.find((f) => f.contact.toLowerCase() === a)
        ?.name ??
      o.shelf
    );
  };
  // This pane shows the live session's tab: the room's marks and where everyone is are drawn here.
  const inSession =
    state.live.active.value && state.live.sessionReading() === reading;
  const [footnote, setFootnote] = useState<SelectedFootnote | null>(null);
  const root = useRef<HTMLDivElement>(null);
  // A phone-width layout (the note gutter, the swipe previews), kept up to date as the window changes.
  const [phone, setPhone] = useState(pageScrolls);
  useEffect(() => {
    if (typeof matchMedia === "undefined") return;
    const mq = matchMedia("(max-width: 720px)");
    const on = () => setPhone(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const prevPreview = useRef<HTMLDivElement>(null);
  const nextPreview = useRef<HTMLDivElement>(null);
  // Scroll memory, the linked verse and the swipe, for this pane on this tab's reading.
  useEffect(() => {
    if (!root.current) return;
    return attachReaderViewport(root.current, reading, {
      onNavigate: () => selection.clear(),
      previews: () =>
        pageScrolls()
          ? { prev: prevPreview.current, next: nextPreview.current }
          : null,
    });
  }, [reading]);
  // The phone's swipe slides the neighbouring chapter in beside this one: fetch both ahead.
  const [neighbours, setNeighbours] = useState<{
    prev: TranslationBookChapter | null;
    next: TranslationBookChapter | null;
  }>({ prev: null, next: null });
  useEffect(() => {
    if (!chapter || !pageScrolls())
      return setNeighbours({ prev: null, next: null });
    let live = true;
    void Promise.all([reading.peek("prev"), reading.peek("next")]).then(
      ([prev, next]) => live && setNeighbours({ prev, next })
    );
    return () => {
      live = false;
    };
  }, [chapter]);
  const translationLabel =
    reading.translation.value?.shortName ?? reading.translationId.value;
  // The translation's own name for its button's label, as seedbible.org reads it out ("Berean Standard Bible").
  const translationFullName =
    reading.translation.value?.name ?? translationLabel;
  // The text on screen, checked against what was published (state/reading/scriptureCheck.ts).
  const check = state.scriptureCheck.of(chapter as never);
  const verseChecks = check && "verses" in check ? check.verses : undefined;
  const saved = state.saves.forPassage(chapterRef).length > 0;
  const bookmarksHere = state.bookmarks.onChapter(
    chapterRef,
    reading.translationId.value
  );
  // Listen: the chapter's recording where it has one, else the device's voice where it speaks the language.
  const audio = state.audio;
  const playing = state.playback.value.isPlaying.value;
  // The page follows the verse being read aloud, as the old reader's does: when it is not wholly on screen it glides
  // to the top, with a heading just above it.
  const heard = active
    ? (state.audio.currentVerse.value ?? state.tts.currentVerse.value)
    : null;
  useEffect(() => {
    if (!playing || heard === null || !root.current) return;
    const el = root.current.querySelector<HTMLElement>(
      `.sb-chapter-content [data-verse-number="${heard}"]`
    );
    const r = el?.getBoundingClientRect();
    if (!el || !r) return;
    const bottom = window.innerHeight - 120;
    if (r.top >= 80 && r.bottom <= bottom) return;
    const prev = el.previousElementSibling as HTMLElement | null;
    const target = prev?.matches(
      "h1, h2, h3, h4, .sb-heading, [class*='heading']"
    )
      ? prev
      : el;
    target.style.scrollMarginTop = "16px";
    target.scrollIntoView({
      block: "start",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  }, [heard, playing]);
  const canPlay =
    audio.available.value || state.tts.canSpeakLanguage(state.speechLang());
  const chapterLabel = `${reading.bookName.value} ${reading.chapterNumber.value}`;

  // A chapter that fails: is its translation one the scripture agent serves at all? (A link to one it does not —
  // `/read/WEB/…` once WEB became ENGWEBP — can never load, so Retry alone would be a dead end.)
  const failed = !!reading.error.value && !chapter;
  const [served, setServed] = useState<boolean | null>(null);
  // Saved translations that hold this chapter, offered when it fails (the old reader's OfflineFallbackSwitch).
  const [savedHere, setSavedHere] = useState<{ id: string; name: string }[]>(
    []
  );
  const [savedPick, setSavedPick] = useState("");
  useEffect(() => {
    if (!failed) return setSavedHere([]);
    let live = true;
    void state.offline
      .holding(
        reading.bookId.value,
        reading.chapterNumber.value,
        reading.translationId.value
      )
      .then((list) => {
        if (!live) return;
        setSavedHere(list);
        setSavedPick(list[0]?.id ?? "");
      });
    return () => {
      live = false;
    };
  }, [failed, reading.bookId.value, reading.chapterNumber.value]);
  const switchTo = (id: string) =>
    void reading.goTo(id, reading.bookId.value, reading.chapterNumber.value);
  useEffect(() => {
    if (!failed) return setServed(null);
    let live = true;
    void reading.loadTranslations().then((list) => {
      if (live && list.length)
        setServed(list.some((x) => x.id === reading.translationId.value));
    });
    return () => {
      live = false;
    };
  }, [failed, reading.translationId.value]);
  const fallbackTranslation = defaultTranslationFor(language);

  // A drag over the text (or a phone's text selection) chooses every verse it touches, as the old reader does; the
  // click that trails the drag must not toggle a verse back off, nor clear the choice.
  const justDragged = useRef(false);
  const chooseDraggedVerses = () => {
    const sel = window.getSelection();
    if (!active || !sel || sel.rangeCount === 0 || sel.isCollapsed) return;
    const range = sel.getRangeAt(0);
    const content = root.current?.querySelector(".sb-chapter-content");
    if (!content || !content.contains(range.commonAncestorContainer)) return;
    const touched = new Set<number>();
    for (const el of content.querySelectorAll<HTMLElement>(
      "[data-verse-number]"
    ))
      if (range.intersectsNode(el))
        touched.add(Number(el.dataset["verseNumber"]));
    if (!touched.size) return;
    sel.removeAllRanges();
    justDragged.current = true;
    selection.select(Math.min(...touched), Math.max(...touched));
  };
  const onVerseClick = (verseNumber: number, event: MouseEvent) => {
    event.stopPropagation();
    if (justDragged.current) {
      justDragged.current = false;
      return;
    }
    selection.toggle(verseNumber, event.shiftKey);
  };
  /** The first of a registry by priority — what a tap on a heading or the title runs. */
  const first = <T extends { priority?: number }>(xs: T[]) =>
    [...xs].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))[0];
  /** A heading tapped chooses its section and opens what an extension offers for it — only while one offers something. */
  const headingTool = first(state.extensions.headingTools.value);
  const onHeadingClick =
    active && headingTool
      ? (
          section: { heading: string; start: number; end: number },
          event: MouseEvent
        ) => {
          event.stopPropagation();
          selection.chooseHeading(section);
          headingTool.onSelect({
            chapterRef: reading.chapterRef.value,
            ...section,
          });
        }
      : undefined;
  /** The chapter title opens what an extension offers for the book; with none, the book picker as before. */
  const onTitleClick = (e: MouseEvent) => {
    e.stopPropagation();
    const tool = first(state.extensions.bookTools.value);
    if (!tool || !active) {
      ui.selector.value = "books";
      return;
    }
    selection.clear();
    selection.clearHeading();
    tool.onSelect({
      chapterRef: reading.chapterRef.value,
      bookId: reading.bookId.value,
      bookName: reading.bookName.value,
    });
  };

  /** Others' marks in the live session, verse by verse, for the off-screen cues. */
  const sessionCues = (): CueMark[] => {
    const me = state.live.me.value;
    const people = state.live.state.value?.participants ?? [];
    const out: CueMark[] = [];
    for (const d of state.live.decorations.value) {
      if (d.by === me) continue;
      const name = people.find((p) => p.agent === d.by)?.name ?? "";
      for (let v = d.start; v <= d.end; v++)
        out.push({
          verse: v,
          ...cueStyle(d.colorId),
          author: { key: d.by, name, color: colorOf(d.by) },
        });
    }
    return out;
  };
  const body = () => {
    // A book this translation does not have (a link from another Bible): the old reader's "Book not found".
    const books = reading.books.value;
    if (
      reading.error.value &&
      !chapter &&
      books.length &&
      !books.some((b) => b.id === reading.bookId.value)
    ) {
      const first = books[0]!;
      return (
        <div className="sb-reader-not-found" role="alert">
          <span
            className="material-symbols-outlined sb-reader-not-found-icon"
            aria-hidden="true"
          >
            search_off
          </span>
          <p className="sb-reader-not-found-title">
            {t("book-not-found-title", { defaultValue: "Book not found" })}
          </p>
          <p className="sb-reader-not-found-body">
            {t("book-not-found-message", {
              defaultValue:
                "We couldn't find that book in {{translationName}}.",
              translationName:
                reading.translation.value?.name ?? translationLabel,
            })}
          </p>
          <button
            type="button"
            className="sb-reader-not-found-action"
            onClick={(e: MouseEvent) => {
              e.stopPropagation();
              void reading.goTo(reading.translationId.value, first.id, 1);
            }}
          >
            {t("book-not-found-action", {
              defaultValue: "Go to {{bookName}} {{chapterNumber}}",
              bookName: first.name,
              chapterNumber: 1,
            })}
          </button>
        </div>
      );
    }
    if (reading.error.value && !chapter) {
      const offlineNow =
        typeof navigator !== "undefined" && navigator.onLine === false;
      const notSaved = !state.offline.has(reading.translationId.value);
      return (
        <div className="sb-reader-error" role="alert">
          <span className="material-symbols-outlined sb-reader-error-icon">
            cloud_off
          </span>
          <h3 className="sb-reader-error-title">
            {served === false
              ? t("translation-not-served", {
                  defaultValue: "This translation isn't available here",
                })
              : t("chapter-unavailable", {
                  defaultValue: "Chapter unavailable",
                })}
          </h3>
          <p
            className="sb-reader-error-message"
            title={reading.error.value ?? undefined}
          >
            {served === false
              ? t("translation-not-served-body", {
                  id: reading.translationId.value,
                  defaultValue:
                    "{{id}} is not among the Bibles this reader serves. Read this chapter in another translation.",
                })
              : t("chapter-unavailable-description", {
                  defaultValue:
                    "We were unable to load the data for this chapter. Please check your internet connection and try again.",
                })}
          </p>
          {savedHere.length > 0 && (
            <p className="sb-reader-error-offline">
              {t("chapter-unavailable-offline-switch", {
                count: savedHere.length,
                bookName: reading.bookName.value,
                chapterNumber: reading.chapterNumber.value,
                defaultValue:
                  "You have {{count}} translations saved on your device that contain {{bookName}} {{chapterNumber}}.",
              })}
            </p>
          )}
          <div className="sb-reader-error-actions">
            {served === false ? (
              <button
                className="sb-reader-error-retry"
                onClick={() =>
                  void reading.goTo(
                    fallbackTranslation,
                    reading.bookId.value,
                    reading.chapterNumber.value
                  )
                }
              >
                {t("read-in-translation", {
                  id: fallbackTranslation,
                  defaultValue: "Read in {{id}}",
                })}
              </button>
            ) : (
              <button
                className="sb-reader-error-retry"
                onClick={() =>
                  void reading.retry().then(() => {
                    // Back on a retry: offer to keep it for offline (the old reader's recovery card).
                    if (!reading.error.value)
                      state.offline.offerRecovery(reading.translation.value);
                  })
                }
              >
                {t("reload", { defaultValue: "Reload" })}
              </button>
            )}
            {savedHere.length === 1 ? (
              <button
                type="button"
                className="sb-reader-error-switch"
                onClick={() => switchTo(savedHere[0]!.id)}
              >
                {t("chapter-unavailable-offline-switch-action", {
                  defaultValue: "Switch to {{name}}",
                  name: savedHere[0]!.name,
                })}
              </button>
            ) : savedHere.length > 1 ? (
              <div className="sb-reader-error-offline-pick">
                <label
                  className="sb-reader-error-offline-label"
                  htmlFor="sb-reader-error-offline-select"
                >
                  {t("chapter-unavailable-offline-switch-choose", {
                    defaultValue: "Choose a saved translation",
                  })}
                </label>
                <select
                  id="sb-reader-error-offline-select"
                  value={savedPick}
                  onChange={(e) =>
                    setSavedPick((e.target as HTMLSelectElement).value)
                  }
                >
                  {savedHere.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="sb-reader-error-switch"
                  onClick={() => switchTo(savedPick || savedHere[0]!.id)}
                >
                  {t("chapter-unavailable-offline-switch-confirm", {
                    defaultValue: "Switch",
                  })}
                </button>
              </div>
            ) : (
              <button
                className="sb-reader-error-switch"
                onClick={(e: MouseEvent) => {
                  e.stopPropagation();
                  ui.selector.value = "translations";
                }}
              >
                {t("choose-translation", {
                  defaultValue: "Choose a translation",
                })}
              </button>
            )}
          </div>
          {offlineNow && notSaved && served !== false && (
            <p className="sb-reader-error-hint">
              {t("chapter-unavailable-download-offline-hint", {
                abbreviation: translationLabel,
                defaultValue:
                  "Once you're back online, download {{abbreviation}} so this doesn't happen again.",
              })}
            </p>
          )}
        </div>
      );
    }
    if (!chapter) {
      return (
        <div
          className="sb-chapter-content sb-chapter-skeleton"
          aria-busy="true"
          aria-label={t("loading-chapter", {
            defaultValue: "Loading chapter…",
          })}
        >
          {[0, 1, 2, 3].map((p) => (
            <div className="sb-chapter-skeleton-paragraph" key={p} />
          ))}
        </div>
      );
    }
    return (
      <ChapterColumn
        chapterId={`${chapter.translation.id}:${chapter.book.id}:${chapter.chapter.number}`}
        stale={reading.loading.value}
        gutter={inSession ? <PresenceGutter state={state} /> : undefined}
        {...(inSession ? { cues: sessionCues() } : {})}
        {...(phone
          ? {
              notes: {
                verses: [
                  ...new Set(notes.filter((n) => n.start).map((n) => n.start)),
                ],
                label: (verse: number) =>
                  t("notes-for-verse", {
                    verse,
                    defaultValue: "Notes for verse {{verse}}",
                  }),
                open: (verse: number) => {
                  ui.pane.value = "notes";
                  ui.focusNoteVerse.value = verse;
                },
              },
            }
          : {})}
      >
        {renderChapterContent(chapter, {
          selectedVerses: active ? selection.verses.value : [],
          ...(study.available ? { translationNote: study.noteButton } : {}),
          ...(study.wordsOn ? { decorateWords: study.decorate } : {}),
          playingVerse: active
            ? (state.audio.currentVerse.value ?? state.tts.currentVerse.value)
            : null,
          highlights,
          decorations: inSession
            ? state.live.decorations.value.map((d) => ({
                id: `session:${d.id}`,
                colorId: d.colorId,
                verse:
                  d.start === d.end
                    ? d.start
                    : ([d.start, d.end] as [number, number]),
              }))
            : [],
          flares: inSession
            ? state.live.flares.value
                .filter((f) => f.chapter === reading.chapterRef.value)
                .map((f) => ({
                  id: f.id,
                  verse: f.verse,
                  color: colorOf(f.agent),
                }))
            : [],
          notes,
          scriptureElements: settings.scripture.value,
          onVerseClick,
          onHeadingClick,
          selectedHeadingStart: active
            ? (selection.heading.value?.start ?? null)
            : null,
          onOpenFootnote: (noteId, verse) => setFootnote({ noteId, verse }),
          onAnnotationVerseClick: (verseNumber, event) => {
            event.stopPropagation();
            ui.pane.value = "notes";
            ui.focusNoteVerse.value = verseNumber;
          },
          friendNotes: new Map(
            [...friendNotes].map(([v, list]) => [
              v,
              t("friend-note-at", {
                names: [...new Set(list.map(friendName))].join(", "),
                defaultValue: "A note from {{names}}",
              }),
            ])
          ),
          // one friend's note opens as its page (their words, their name); several, Discover's notes for the chapter
          onFriendNoteClick: (verseNumber) => {
            const list = friendNotes.get(verseNumber) ?? [];
            const ref = list.length === 1 ? sharedRefOf(list[0]!) : null;
            if (ref) ui.shared.value = ref;
            else ui.pane.value = "discover";
          },
          ...(verseChecks
            ? { verseChecks, verseCheckTitle: verseCheckTitle(t) }
            : {}),
        })}
        {active && !embed && <PlanBelongs state={state} reading={reading} />}
        {chapter.translation.licenseNotice && (
          <p className="sb-translation-license-notice">
            {chapter.translation.licenseNotice}
          </p>
        )}
        {chapter.translation.website && (
          <p className="sb-translation-website">
            <a
              href={chapter.translation.website}
              target="_blank"
              rel="noreferrer"
            >
              {t("information-about-this-translation", {
                defaultValue: "Information about this translation",
              })}
            </a>
          </p>
        )}
      </ChapterColumn>
    );
  };

  const note =
    footnote &&
    chapter?.chapter.footnotes.find((f) => f.noteId === footnote.noteId);

  // An embed's header, as the old reader's: the chapter opened in Seed Bible itself, and the Theme & text sheet.
  const embed = ui.embed.value;
  const embedActions = (
    <>
      <button
        type="button"
        className="sb-bible-reader-action-button sb-bible-reader-open-tab"
        aria-label={t("open-in-new-tab", { defaultValue: "Open in New Tab" })}
        title={t("open-in-new-tab", { defaultValue: "Open in New Tab" })}
        onClick={(e: MouseEvent) => {
          e.stopPropagation();
          window.open(
            `${location.origin}${routeOf({
              translationId: reading.translationId.value,
              bookId: reading.bookId.value,
              chapterNumber: reading.chapterNumber.value,
            })}`,
            "_blank",
            "noopener,noreferrer"
          );
        }}
      >
        <span className="material-symbols-outlined">open_in_new</span>
      </button>
      <button
        type="button"
        className="sb-bible-reader-action-button sb-bible-reader-mobile-header-settings"
        aria-label={t("settings", { defaultValue: "Settings" })}
        title={t("settings", { defaultValue: "Settings" })}
        onClick={(e: MouseEvent) => {
          e.stopPropagation();
          ui.textSheet.value = true;
        }}
      >
        <InfoSettingsIcon />
      </button>
    </>
  );

  // Buttons extensions add to the chapter header (the old reader's quick tools); an embed keeps only those that ask.
  const extensionButtons = [...state.extensions.headerButtons.value]
    .filter(
      (b) =>
        (!embed || b.showInEmbedded) &&
        (!b.isVisible || b.isVisible(chapterRef))
    )
    .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
    .map((b) => (
      <button
        key={b.id}
        type="button"
        className="sb-bible-reader-action-button sb-bible-reader-extension-button"
        aria-label={b.label}
        title={b.label}
        onClick={(e: MouseEvent) => {
          e.stopPropagation();
          b.onSelect(chapterRef);
        }}
      >
        <span className="material-symbols-outlined">{b.icon}</span>
      </button>
    ));

  // The chapter's own actions, the same on the desktop header and the phone's; Save and Bookmark step aside while a
  // playlist plays (the old reader's rule: the playlist's own card is what is being read).
  const saveButtons = state.playlists.playing.value ? null : (
    <>
      <button
        type="button"
        className={`sb-bible-reader-save-button${saved ? " sb-bible-reader-save-button-saved" : ""}`}
        aria-label={
          saved
            ? t("edit-save", { defaultValue: "Edit save" })
            : t("save-chapter", { defaultValue: "Save chapter" })
        }
        title={
          saved
            ? t("edit-save", { defaultValue: "Edit save" })
            : t("save-chapter", { defaultValue: "Save chapter" })
        }
        onClick={(e: MouseEvent) => {
          e.stopPropagation();
          openSavePicker(state, chapterRef, null, reading.translationId.value);
        }}
      >
        {/* seedbible.org's SaveStarIcon: one outlined star, filled once the chapter is saved. */}
        <StarIcon
          width={22}
          height={22}
          fill={saved ? "currentColor" : "none"}
          stroke-width="1.5"
          aria-hidden="true"
        />
      </button>
      <button
        type="button"
        className={`sb-bible-reader-bookmark-button${bookmarksHere.length ? " sb-bible-reader-save-button-saved" : ""}`}
        aria-label={bookmarkButtonLabel(t, bookmarksHere)}
        title={bookmarkButtonLabel(t, bookmarksHere)}
        onClick={(e: MouseEvent) => {
          e.stopPropagation();
          ui.bookmarkPicker.value = {
            chapterRef,
            edition: reading.translationId.value,
          };
        }}
      >
        <BookmarkStackIcon bookmarks={bookmarksHere} />
      </button>
    </>
  );
  // seedbible.org's quick tool: Share in its toolbar item (the header's `sb-quick-toolbar`).
  // seedbible.org's "discover-content-panel" quick tool: the card beside the text (lit) or below it; shown only on a
  // desktop while the card has something in it.
  const discoverItem = (
    <div className="sb-quick-toolbar-item">
      <button
        type="button"
        className="sb-quick-toolbar-button"
        aria-label={t("discover-content-panel", {
          defaultValue: "Discover content",
        })}
        title={t("discover-content-panel", {
          defaultValue: "Discover content",
        })}
        aria-pressed={settings.discoverInline.value}
        onClick={(e: MouseEvent) => {
          e.stopPropagation();
          settings.discoverInline.value = !settings.discoverInline.value;
        }}
      >
        <span
          className={`material-symbols-outlined${settings.discoverInline.value ? " sb-quick-tool-icon-active" : ""}`}
        >
          explore
        </span>
      </button>
    </div>
  );
  const shareItem = (
    <div className="sb-quick-toolbar-item">
      <button
        type="button"
        className="sb-quick-toolbar-button"
        aria-label={t("share", { defaultValue: "Share" })}
        title={t("share", { defaultValue: "Share" })}
        onClick={(e: MouseEvent) => {
          e.stopPropagation();
          ui.share.value = {
            title: chapterLabel,
            url: `${location.origin}${routeOf({
              translationId: reading.translationId.value,
              bookId: reading.bookId.value,
              chapterNumber: reading.chapterNumber.value,
            })}`,
          };
        }}
      >
        <span className="material-symbols-outlined">share</span>
        <span className="sr-only">{t("share", { defaultValue: "Share" })}</span>
      </button>
    </div>
  );

  return (
    <>
      <div
        ref={root}
        onContextMenu={(e: MouseEvent) => {
          // A right-click on a verse opens the verse toolbar as a menu at the pointer (the old ContextMenu).
          const el = (e.target as HTMLElement | null)?.closest<HTMLElement>(
            "[data-verse-number]"
          );
          if (!el || !active) return;
          e.preventDefault();
          const n = Number(el.dataset["verseNumber"]);
          if (!selection.verses.value.includes(n)) selection.select(n, n);
          ui.verseMenuAt.value = { x: e.clientX, y: e.clientY };
        }}
        className={`sb-bible-reader sb-font-size-${settings.fontSize.value}${active ? " sb-bible-reader-active" : ""}`}
        // The translation's own direction (Hebrew, Arabic run right to left), as the old reader sets it.
        dir={reading.translation.value?.textDirection}
        onPointerDown={() => (justDragged.current = false)}
        onPointerUp={chooseDraggedVerses}
        onClick={() => {
          if (justDragged.current) {
            justDragged.current = false;
            return;
          }
          selection.clear();
        }}
      >
        <div className="sb-bible-reader-mobile-header">
          <div className="sb-bible-reader-mobile-header-text">
            <h1 className="sb-bible-reader-mobile-header-title">
              <button
                type="button"
                className="sb-bible-reader-mobile-header-translation"
                aria-label={t("change-translation", {
                  name: translationFullName,
                  defaultValue: `Change translation (${translationFullName})`,
                })}
                onClick={(e: MouseEvent) => {
                  e.stopPropagation();
                  ui.selector.value = "translations";
                }}
              >
                {translationLabel}
              </button>
            </h1>
          </div>
          {!embed && notes.length > 0 && (
            <button
              type="button"
              className="sb-bible-reader-mobile-header-notes"
              aria-label={t("chapter-notes-count", {
                defaultValue: "{{count}} notes for this chapter",
                count: notes.length,
              })}
              title={t("chapter-notes-count", {
                defaultValue: "{{count}} notes for this chapter",
                count: notes.length,
              })}
              onClick={(e: MouseEvent) => {
                e.stopPropagation();
                ui.pane.value = "notes";
                ui.focusNoteVerse.value = Math.min(
                  ...notes.map((n) => n.start || 1)
                );
              }}
            >
              <span className="material-symbols-outlined" aria-hidden="true">
                sticky_note_2
              </span>
              <span className="sb-bible-reader-mobile-header-notes-count">
                {notes.length}
              </span>
            </button>
          )}
          <div className="sb-bible-reader-mobile-header-actions">
            {embed ? (
              <>
                {extensionButtons}
                {embedActions}
              </>
            ) : (
              <>
                {saveButtons}
                {extensionButtons}
                <div className="sb-quick-toolbar sb-quick-toolbar-mobile-header">
                  {shareItem}
                </div>
                {inSession && <SessionPeopleStack state={state} />}
                <button
                  type="button"
                  className="sb-bible-reader-mobile-header-settings"
                  aria-label={t("settings", { defaultValue: "Settings" })}
                  title={t("settings", { defaultValue: "Settings" })}
                  onClick={(e: MouseEvent) => {
                    e.stopPropagation();
                    ui.textSheet.value = true;
                  }}
                >
                  <InfoSettingsIcon />
                </button>
              </>
            )}
          </div>
        </div>
        <div className="sb-bible-reader-header">
          <div className="sb-bible-reader-heading">
            <h2 className="sb-bible-reader-title" onClick={onTitleClick}>
              <span className="sb-bible-reader-book">
                {reading.bookName.value}
              </span>
              <span className="sb-bible-reader-title-sep" aria-hidden="true">
                {" "}
              </span>
              <span className="sb-bible-reader-chapter">
                {reading.chapterNumber.value}
              </span>
            </h2>
            <button
              type="button"
              className="sb-bible-reader-translation"
              aria-label={t("change-translation", {
                name: translationFullName,
                defaultValue: `Change translation (${translationFullName})`,
              })}
              title={
                check?.status === "verified"
                  ? t("scripture-verified-tooltip", {
                      name: translationLabel,
                      defaultValue: `${translationLabel} · Verified against its publisher's text`,
                    })
                  : undefined
              }
              onClick={(e: MouseEvent) => {
                e.stopPropagation();
                ui.selector.value = "translations";
              }}
            >
              {translationLabel}
            </button>
            {/* seedbible.org's header has no badge: a verified text says so on the translation's tooltip, and only a
                failed check shows here. */}
            {check?.status === "differs" && (
              <ScriptureCheckBadge
                check={check}
                translationName={
                  reading.translation.value?.name ?? translationLabel
                }
                chapterLabel={`${reading.bookName.value} ${reading.chapterNumber.value}`}
              />
            )}
          </div>
          <div className="sb-bible-reader-actions">
            {embed ? embedActions : null}
            {!embed && reading.fromDevice.value && (
              <span
                className="sb-reader-from-device"
                title={t("read-from-device", {
                  defaultValue: "Read from this device",
                })}
              >
                <span className="material-symbols-outlined">offline_pin</span>
              </span>
            )}
            {/* The old reader's chapter actions, in its order. */}
            {!embed && saveButtons}
            {extensionButtons}
            {!embed && (
              <div className="sb-quick-toolbar sb-quick-toolbar-reader">
                {active &&
                  settings.showDiscovered.value &&
                  ui.pane.value === "none" &&
                  ui.discoverCardHasContent.value &&
                  discoverItem}
                {shareItem}
                {active && canPlay && (
                  <div className="sb-quick-toolbar-item">
                    <button
                      type="button"
                      className="sb-quick-toolbar-button"
                      aria-label={
                        playing
                          ? t("pause", { defaultValue: "Pause" })
                          : t("listen", { defaultValue: "Listen" })
                      }
                      title={
                        playing
                          ? t("pause", { defaultValue: "Pause" })
                          : t("listen", { defaultValue: "Listen" })
                      }
                      onClick={(e: MouseEvent) => {
                        e.stopPropagation();
                        state.togglePlay();
                      }}
                    >
                      {/* seedbible.org's Listen tool: the theme's colour, a play (or pause) mark in it. */}
                      <svg
                        width="28"
                        height="28"
                        viewBox="0 0 36 36"
                        fill="none"
                        aria-hidden="true"
                      >
                        <circle
                          cx="18"
                          cy="18"
                          r="18"
                          style={{ fill: "var(--sb-primary-color, #e07b4c)" }}
                        />
                        {playing ? (
                          <path
                            d="M13 11h4v14h-4zM19 11h4v14h-4z"
                            style={{
                              fill: "var(--sb-primary-font-color, #fff)",
                            }}
                          />
                        ) : (
                          <path
                            d="M14 25V11L25 18L14 25Z"
                            style={{
                              fill: "var(--sb-primary-font-color, #fff)",
                            }}
                          />
                        )}
                      </svg>
                      <span className="sr-only">
                        {playing
                          ? t("pause", { defaultValue: "Pause" })
                          : t("listen", { defaultValue: "Listen" })}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        <div
          className={`sb-bible-reader-content${settings.discoverInline.value ? "" : " sb-bible-reader-content--discover-below"}`}
        >
          <div className="sb-bible-reader-main-content">
            <h2
              className="sb-bible-reader-mobile-content-title sb-bible-reader-mobile-content-title-tappable"
              onClick={onTitleClick}
            >
              <span className="sb-bible-reader-book">
                {reading.bookName.value}
              </span>
              <span className="sb-bible-reader-chapter">
                {reading.chapterNumber.value}
              </span>
            </h2>
            {study.available && active && !ui.embed.value && (
              <div className="sb-study-tools">
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => study.open(selection.verses.value[0])}
                >
                  <span
                    className="material-symbols-outlined"
                    aria-hidden="true"
                  >
                    menu_book
                  </span>{" "}
                  Greek study
                </button>
                {study.showWordControl && (
                  <label>
                    <input
                      type="checkbox"
                      checked={study.checked}
                      onChange={(e) =>
                        study.setWordsOn(e.currentTarget.checked)
                      }
                    />
                    Show word notes
                  </label>
                )}
                {(study.noteStatus || study.wordsStatus) && (
                  <span role="status">
                    {study.noteStatus || study.wordsStatus}
                  </span>
                )}
              </div>
            )}
            {body()}
          </div>
          {/* The old reader's Discover card in the chapter — not while a side pane is open: it would repeat the pane
              and squeeze the text. */}
          {active &&
            settings.showDiscovered.value &&
            ui.pane.value === "none" && <DiscoverPanel state={state} />}
        </div>

        {study.dialog}
        {footnote && (
          <div
            className="sb-footnote-modal-overlay"
            onClick={(e: MouseEvent) => {
              e.stopPropagation();
              setFootnote(null);
            }}
          >
            <div
              className="sb-footnote-modal"
              role="dialog"
              onClick={(e: MouseEvent) => e.stopPropagation()}
            >
              <div className="sb-footnote-modal-header">
                <h3 className="sb-footnote-modal-title">
                  {reading.bookName.value} {reading.chapterNumber.value}
                  {footnote.verse ? `:${footnote.verse.number}` : ""}
                </h3>
                <button
                  className="sb-footnote-modal-close"
                  aria-label={t("close-footnote", {
                    defaultValue: "Close footnote",
                  })}
                  onClick={() => setFootnote(null)}
                >
                  <span className="material-symbols-outlined">close</span>
                </button>
              </div>
              <div className="sb-footnote-modal-content">
                <ReferenceText
                  text={note?.text ?? ""}
                  books={reading.books.value}
                  onReference={(r) => {
                    setFootnote(null);
                    void reading
                      .goTo(reading.translationId.value, r.bookId, r.chapter)
                      .then(() => {
                        if (r.from) selection.select(r.from, r.to ?? r.from);
                      });
                  }}
                />
              </div>
            </div>
          </div>
        )}
      </div>
      <SwipePreview
        ref={prevPreview}
        chapter={neighbours.prev}
        scripture={settings.scripture.value}
        fontSize={settings.fontSize.value}
      />
      <SwipePreview
        ref={nextPreview}
        chapter={neighbours.next}
        scripture={settings.scripture.value}
        fontSize={settings.fontSize.value}
      />
    </>
  );
}

/** A neighbouring chapter as the swipe shows it sliding in: its title and text, nothing to tap. */
const SwipePreview = forwardRef<
  HTMLDivElement,
  {
    chapter: TranslationBookChapter | null;
    scripture: ChapterContentOptions["scriptureElements"];
    fontSize: string | number;
  }
>(function SwipePreview({ chapter, scripture, fontSize }, ref) {
  return (
    <div
      ref={ref}
      className={`sb-reader-swipe-preview sb-bible-reader sb-font-size-${fontSize}`}
      dir={chapter?.translation.textDirection}
      aria-hidden="true"
      style={{ visibility: "hidden" }}
    >
      {chapter && (
        <>
          <div className="sb-reader-swipe-preview-header">
            <span className="sb-reader-swipe-preview-title">
              {chapter.book.name} {chapter.chapter.number}
            </span>
            <span className="sb-reader-swipe-preview-translation">
              {chapter.translation.shortName}
            </span>
          </div>
          <div className="sb-chapter-content">
            {renderChapterContent(chapter, {
              selectedVerses: [],
              highlights: [],
              notes: [],
              scriptureElements: scripture,
              onVerseClick: () => {},
              onOpenFootnote: () => {},
              onAnnotationVerseClick: () => {},
            })}
          </div>
        </>
      )}
    </div>
  );
});
