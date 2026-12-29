import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { JSX } from "preact";
import {
  researchPhrases,
  translationNotesFor,
  type TranslationNote,
  type SourceResearch,
  type GreekDecision,
  type ResearchPhrase,
} from "@seed/scripture/sourceResearch";
import type { TranslationBookChapter } from "../../backend/bible";
import type { ReaderState } from "../../state";
import { getVersePlainText } from "./chapterContent";
import "./greek-study.css";

interface StudyVerse {
  text: string;
  research: SourceResearch;
  phrases: ResearchPhrase[];
  notes: TranslationNote[];
}
type StudyMap = Map<number, StudyVerse>;
interface Selection {
  verse: number;
  firstAvailable?: boolean;
  decision?: number;
  word?: number;
}

export function useGreekStudy(
  chapter: TranslationBookChapter | null,
  store: ReaderState["stores"]["chapters"],
  enabled: boolean
) {
  const available =
    enabled && chapter?.translation.id === "rbs-1" && chapter.book.id === "PHP";
  const hinted = Boolean(
    chapter?.chapter.translationNoteVerses?.some(
      (v) => Number.isInteger(v) && v > 0
    )
  );
  const [requested, setRequested] = useState<TranslationBookChapter | null>(
    null
  );
  const [wordsOn, setWordsOn] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{
    chapter: TranslationBookChapter;
    verses: StudyMap;
    failed: boolean;
  } | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  useEffect(() => {
    setSelection(null);
    setWordsOn(false);
  }, [chapter, available]);
  useEffect(() => {
    if (!available || !chapter || (!hinted && requested !== chapter)) return;
    let current = true;
    setResult(null);
    async function load(view: TranslationBookChapter) {
      const { loadChapterInterpretations } =
        await import("../../extensions/interpretations");
      const root = (
        view as TranslationBookChapter & {
          verification?: { corpusRoot?: string };
        }
      ).verification?.corpusRoot;
      if (!root) throw new Error("Chapter release identity is unavailable");
      const doc = await loadChapterInterpretations(
        view.translation.id,
        view.book.id,
        view.chapter.number,
        store,
        fetch,
        true,
        root
      );
      const verses: StudyMap = new Map();
      if (
        !doc ||
        doc.edition !== view.translation.id ||
        doc.book !== view.book.id ||
        doc.chapter !== view.chapter.number
      )
        throw new Error("Chapter evidence is unavailable");
      const words = new Map(
        view.chapter.content.flatMap((v) =>
          v?.type === "verse"
            ? [[v.number, getVersePlainText(v.content)] as const]
            : []
        )
      );
      for (const v of doc.verses) {
        const research = v.interpretation.sourceProposal?.sourceResearch;
        if (
          v.sourceResearchVerified &&
          research &&
          v.text === words.get(v.verse)
        )
          verses.set(v.verse, {
            text: v.text,
            research,
            phrases: researchPhrases(v.text, research),
            notes: translationNotesFor(v.text, research),
          });
      }
      if (current)
        setResult({
          chapter: view,
          verses,
          failed: doc.verses.some(
            (v) =>
              v.interpretation.sourceProposal?.sourceResearch &&
              (!v.sourceResearchVerified || v.text !== words.get(v.verse))
          ),
        });
    }
    void load(chapter).catch(() => {
      if (current) setResult({ chapter, verses: new Map(), failed: true });
    });
    return () => {
      current = false;
    };
  }, [chapter, available, store, attempt, requested, hinted]);
  const data = result?.chapter === chapter && available ? result : null;
  const entries = useMemo(
    () => [...(data?.verses.keys() ?? [])].sort((a, b) => a - b),
    [data]
  );
  const open = (verse?: number, decision?: number, word?: number) => {
    if (!hinted) setRequested(chapter);
    setSelection({
      verse: verse ?? entries[0] ?? 1,
      decision,
      firstAvailable: verse === undefined,
      word,
    });
  };
  const hasPhrases = [...(data?.verses.values() ?? [])].some(
    (v) => v.phrases.length > 0
  );

  function decorate(verse: number, text: string): JSX.Element | string {
    const record = data?.verses.get(verse);
    // The English range is measured against the frozen whole verse. Split text parts remain available in the study.
    if (!record?.phrases.length || record.text !== text) return text;
    let end = 0;
    const parts = [];
    for (const p of record.phrases) {
      const i = p.decisions[0];
      const decision =
        i === undefined ? undefined : record.research.greekDecisions[i];
      const phrase = text.slice(p.start, p.end);
      const choice = record.research.choices?.find(
        (c) => c.slot === p.choiceSlot && c.wording === phrase
      );
      const readback = record.research.readback;
      const observations =
        decision &&
        readback?.observations.filter(
          (o, index) =>
            o.quote.includes(phrase) &&
            readback.observed.some(
              (r) =>
                r.item === index + 1 &&
                r.verdict === "supported" &&
                r.slots.some((s) => decision.slots.includes(s))
            )
        );
      const tip = choice
        ? choice.wording + " · " + choice.reason
        : greekFor(record.research, decision?.slots ?? []) +
          " · " +
          (observations?.length === 1
            ? "English readback of “" +
              observations[0]!.quote +
              "” · " +
              observations[0]!.conveys
            : (decision?.supported ?? ""));
      parts.push(
        text.slice(end, p.start),
        <button
          key={p.start}
          type="button"
          className="sb-study-word"
          aria-label={phrase + " · Greek study"}
          aria-description={tip}
          aria-haspopup="dialog"
          data-explanation={tip}
          title={tip}
          onClick={(event: MouseEvent) => {
            event.stopPropagation();
            open(verse, i, p.choiceSlot);
          }}
        >
          {phrase}
        </button>
      );
      end = p.end;
    }
    return (
      <>
        {parts}
        {text.slice(end)}
      </>
    );
  }
  return {
    available,
    wordsOn: wordsOn && hasPhrases,
    showWordControl: !data || hasPhrases,
    checked: wordsOn,
    wordsStatus:
      !wordsOn || hasPhrases
        ? ""
        : !data
          ? "Checking word notes…"
          : "Word notes are unavailable for this chapter.",
    setWordsOn: (checked: boolean) => {
      setWordsOn(checked);
      if (checked && !hinted) setRequested(chapter);
    },
    noteStatus: hinted
      ? !data
        ? "Checking translation notes…"
        : data.failed
          ? "Seed could not verify all chapter notes."
          : ""
      : "",
    noteButton: (verse: number) => {
      if (!data?.verses.get(verse)?.notes.length) return null;
      return (
        <sup className="sb-translation-note-mark">
          <button
            type="button"
            aria-haspopup="dialog"
            aria-label={`Translation note for ${chapter!.book.name} ${chapter!.chapter.number}:${verse}`}
            onClick={(e: MouseEvent) => {
              e.stopPropagation();
              open(verse);
            }}
          >
            Note
          </button>
        </sup>
      );
    },
    decorate,
    open,
    dialog:
      selection && available && chapter ? (
        <StudyDialog
          book={chapter.book.name}
          chapter={chapter.chapter.number}
          entries={entries}
          selection={selection}
          record={data?.verses.get(selection.verse)}
          loading={!data}
          failed={data?.failed ?? false}
          onSelect={open}
          close={() => setSelection(null)}
          retry={() => setAttempt(attempt + 1)}
        />
      ) : null,
  };
}

function greekFor(research: SourceResearch, slots: number[]) {
  return research.greek
    .filter((w) => slots.includes(w.slot))
    .map((w) => w.text)
    .join(" ");
}
export function TranslationNotes({
  notes,
  research,
}: {
  notes: TranslationNote[];
  research: SourceResearch;
}) {
  const groups = new Map<string, TranslationNote[]>();
  for (const note of notes) {
    const positions = [...new Set(note.slots)].sort((a, b) => a - b);
    const key = JSON.stringify([note.wording, note.alternative, positions]);
    const group = groups.get(key);
    if (group) group.push(note);
    else groups.set(key, [note]);
  }
  if (!groups.size) return null;
  return (
    <aside className="sb-study-note" aria-label="Translation notes">
      <h3>{groups.size === 1 ? "Translation note" : "Translation notes"}</h3>
      {[...groups.values()].map((basis, i) => {
        const n = basis[0]!;
        const slots = [...new Set(basis.flatMap((b) => b.slots))];
        const reviewers = [
          ...new Set(
            basis.map((b) =>
              [b.reviewer.model, b.reviewer.provider, b.reviewer.revision]
                .filter(Boolean)
                .join(" · ")
            )
          ),
        ];
        return (
          <section key={i}>
            <blockquote>{n.wording}</blockquote>
            <p>{n.note}</p>
            <p>
              <strong>Alternative reading</strong> · {n.alternative}
            </p>
            {basis.some(
              (b) => b.openQuote || b.textOnly || b.reason || b.note !== n.note
            ) && (
              <details>
                <summary>Why the wording needs a note</summary>
                {basis.map((b, j) => (
                  <section key={j}>
                    {b.side && b.item && (
                      <h5>
                        {b.side === "observed"
                          ? "English observation"
                          : "Greek requirement"}{" "}
                        {b.item}
                      </h5>
                    )}
                    {b.note !== n.note && <p>{b.note}</p>}
                    {b.openQuote && (
                      <blockquote lang="grc">{b.openQuote}</blockquote>
                    )}
                    {b.textOnly && (
                      <p>
                        English wording alone · {b.textOnly.verdict} ·{" "}
                        {b.textOnly.reason}
                      </p>
                    )}
                    {b.reason && <p>{b.reason}</p>}
                  </section>
                ))}
              </details>
            )}
            <small>
              <span lang="grc">{greekFor(research, slots)}</span> · Reviewed by{" "}
              {reviewers.join(", ")}
            </small>
          </section>
        );
      })}
    </aside>
  );
}
function WordChoices({
  research,
  initial,
}: {
  research: SourceResearch;
  initial?: number;
}) {
  const choices = research.choices ?? [];
  const slots = research.greek.map((w) => ({
    ...w,
    english: [
      ...new Set(
        research.alignments
          .filter((a) => a.slot === w.slot)
          .map((a) => a.english)
      ),
    ].join(" / "),
  }));
  const [pos, setPos] = useState(initial ?? choices[0]?.slot ?? slots[0]?.slot);
  const word = slots.find((w) => w.slot === pos);
  const also = word?.english
    ? slots.filter((w) => w.slot !== pos && w.english === word.english)
    : [];
  return (
    <details className="sb-study-section" open={initial !== undefined}>
      <summary>Greek words and translation alternatives</summary>
      <label className="sb-study-select">
        Greek word{" "}
        <select
          aria-label="Greek word"
          value={pos}
          onChange={(e) => setPos(Number(e.currentTarget.value))}
        >
          {slots.map((w) => (
            <option key={w.slot} value={w.slot}>
              {w.slot} · {w.text}
              {w.english ? " · " + w.english : ""}
            </option>
          ))}
        </select>
      </label>
      {word && (
        <p>
          Position {pos} · <span lang="grc">{word.text}</span>
          {word.english && <> · {word.english}</>}
        </p>
      )}
      {also.length > 0 && (
        <p>
          Also aligned to “{word?.english}”{" "}
          {also.map((w) => (
            <button key={w.slot} type="button" onClick={() => setPos(w.slot)}>
              Position {w.slot} · <span lang="grc">{w.text}</span>
            </button>
          ))}
        </p>
      )}
      {choices.length > 0 && (
        <>
          <h4>Recorded phrase choices</h4>
          {choices.map((c, i) => (
            <figure key={i}>
              <figcaption>
                Phrase anchored at position {c.slot} ·{" "}
                <span lang="grc">{greekFor(research, [c.slot])}</span>
              </figcaption>
              <blockquote>{c.wording}</blockquote>
              <p>
                <strong>Alternative considered</strong> · {c.alternative}
              </p>
              <p>{c.reason}</p>
              {c.writings && c.writings.length > 0 && (
                <details>
                  <summary>
                    Writings cited for this wording ({c.writings.length})
                  </summary>
                  {c.writings.map((w, i) => (
                    <figure key={i}>
                      <figcaption>
                        {w.locator}
                        {w.source?.startsWith("https://") && (
                          <>
                            {" "}
                            ·{" "}
                            <a href={w.source} target="_blank" rel="noreferrer">
                              Source record
                            </a>
                          </>
                        )}
                        <small>
                          {[w.attribution, w.period, w.role, w.licence]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </figcaption>
                      <blockquote lang="grc">{w.quote}</blockquote>
                      <p>
                        {w.stance && <strong>{w.stance} · </strong>}
                        {w.contribution}
                      </p>
                    </figure>
                  ))}
                </details>
              )}
            </figure>
          ))}
        </>
      )}
    </details>
  );
}

function Decision({
  research,
  decision,
}: {
  research: SourceResearch;
  decision: GreekDecision;
}) {
  return (
    <article className="sb-study-decision">
      <h4 lang="grc">{greekFor(research, decision.slots)}</h4>
      {(
        [
          ["What the Greek supports", decision.supported],
          ["What remains open", decision.open],
          ["Meaning to preserve", decision.preserve],
        ] as const
      ).map(
        ([label, words]) =>
          words && (
            <section key={label}>
              <h5>{label}</h5>
              <p lang="grc">{words}</p>
            </section>
          )
      )}
      {decision.witnesses.length > 0 && (
        <details>
          <summary>Ancient evidence ({decision.witnesses.length})</summary>
          {decision.witnesses.map((w, i) => (
            <figure key={i}>
              <blockquote lang="grc">{w.quote}</blockquote>
              <figcaption>
                {w.locator}
                {w.source?.startsWith("https://") ? (
                  <>
                    {" "}
                    ·{" "}
                    <a href={w.source} target="_blank" rel="noreferrer">
                      Source record
                    </a>
                  </>
                ) : w.source ? (
                  " · " + w.source
                ) : (
                  ""
                )}
                <small>
                  {[w.attribution, w.period, w.genre, w.role, w.licence]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
                {w.possibleVerbalDependence && (
                  <small>Shared wording may reflect literary dependence.</small>
                )}
              </figcaption>
            </figure>
          ))}
        </details>
      )}
    </article>
  );
}

export function MechanicalChecks({ research }: { research: SourceResearch }) {
  if (!research.checkReview?.length) return null;
  return (
    <details className="sb-study-section">
      <summary>Mechanical checks reviewed</summary>
      {research.checkReview.map((r, i) => (
        <article key={i} className="sb-study-decision">
          <h4>Original flag · {r.kind.replaceAll("-", " ")}</h4>
          <p>{r.detail}</p>
          <h5>Accepted wording</h5>
          <blockquote>{r.wording}</blockquote>
          <h5>
            {r.side === "required"
              ? "Greek requirement"
              : "English observation"}{" "}
            {r.item}
          </h5>
          <p lang="grc">{greekFor(research, r.slots)}</p>
          <p>{r.reason}</p>
        </article>
      ))}
    </details>
  );
}

export function IndependentReview({ research }: { research: SourceResearch }) {
  const review = research.adjudication;
  if (!review?.decisions.length) return null;
  return (
    <details className="sb-study-section">
      <summary>Independent review of disputed wording</summary>
      <p>
        Reviewed by{" "}
        {[
          review.reviewer.model,
          review.reviewer.provider,
          review.reviewer.revision,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {review.decisions.map((d, i) => (
        <article className="sb-study-decision" key={i}>
          <h4>
            {d.side === "observed"
              ? "English observation"
              : "Greek requirement"}{" "}
            {d.item}
          </h4>
          {d.side === "observed" &&
            research.readback?.observations[d.item - 1] && (
              <blockquote>
                {research.readback.observations[d.item - 1]!.quote}
              </blockquote>
            )}
          {d.side === "required" && research.greekDecisions[d.item - 1] && (
            <blockquote lang="grc">
              {research.greekDecisions[d.item - 1]!.preserve}
            </blockquote>
          )}
          <h5>Original assessment · {d.original.verdict}</h5>
          <p lang="grc">{greekFor(research, d.original.slots)}</p>
          <p dir="auto">{d.original.reason}</p>
          <h5>Case for the concern</h5>
          <p dir="auto">{d.caseForConcern}</p>
          <h5>Case for the reading</h5>
          <p dir="auto">{d.caseForReading}</p>
          {d.clarification && (
            <details>
              <summary>Clarification of the published wording</summary>
              <h5>
                Previous source assessment · {d.clarification.previous.verdict}
              </h5>
              <p lang="grc">
                {greekFor(research, d.clarification.previous.slots)}
              </p>
              <p>{d.clarification.previous.reason}</p>
              <h5>Wording rechecked</h5>
              <blockquote>{d.clarification.quote}</blockquote>
              <h5>Concern rechecked</h5>
              <p>{d.clarification.caseForConcern}</p>
              <h5>Case for the wording</h5>
              <p>{d.clarification.caseForReading}</p>
              <p>{d.clarification.reason}</p>
            </details>
          )}
          <h5>Final assessment · {d.final.verdict}</h5>
          <p lang="grc">{greekFor(research, d.final.slots)}</p>
          <p dir="auto">{d.final.reason}</p>
        </article>
      ))}
    </details>
  );
}

function SourceLink({
  link,
}: {
  link: NonNullable<SourceResearch["sourceLink"]>;
}) {
  const { receipt } = link;
  const review = receipt.review;
  const cited = new Set(
    receipt.reviewed && Array.isArray(review?.citations) ? review.citations : []
  );
  return (
    <details className="sb-study-section">
      <summary>Related passages</summary>
      <p>{receipt.request.question.replaceAll("-", " ")}</p>
      {receipt.request.anchor && (
        <blockquote dir="auto" lang={receipt.request.anchor.language}>
          {receipt.request.anchor.quote}
        </blockquote>
      )}
      {receipt.request.decision && <p dir="auto">{receipt.request.decision}</p>}
      {!receipt.reviewed && (
        <p>The related passages were retrieved without a reviewed finding.</p>
      )}
      {receipt.reviewed && review && (
        <p>Review outcome · {review.status.replaceAll("-", " ")}</p>
      )}
      {receipt.reviewed && review?.reading && (
        <p dir="auto">{review.reading}</p>
      )}
      {receipt.witnesses.map((w, i) => (
        <figure key={i}>
          <blockquote dir="auto" lang={w.language}>
            {w.quote}
          </blockquote>
          <figcaption>
            {w.locator}
            {w.source?.startsWith("https://") ? (
              <>
                {" "}
                ·{" "}
                <a href={w.source} target="_blank" rel="noreferrer">
                  Source record
                </a>
              </>
            ) : w.source ? (
              " · " + w.source
            ) : (
              ""
            )}
            <small>
              {[
                w.attribution,
                w.role,
                cited.has(i) ? "Cited in review" : "Retrieved passage",
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
          </figcaption>
        </figure>
      ))}
      {receipt.reviewed &&
        receipt.key &&
        receipt.sha256 &&
        [receipt.key, receipt.sha256].every((value) =>
          /^[0-9a-f]{64}$/.test(value)
        ) && (
          <p>
            <a
              href={
                "https://scripture.faithnet.io/ask/source-link-receipt?key=" +
                receipt.key +
                "&sha256=" +
                receipt.sha256
              }
              target="_blank"
              rel="noreferrer"
            >
              View the source receipt shared with Ask
            </a>
          </p>
        )}
    </details>
  );
}

function StudyDialog(p: {
  book: string;
  chapter: number;
  entries: number[];
  selection: Selection;
  record?: StudyVerse;
  loading: boolean;
  failed: boolean;
  onSelect: (verse: number, decision?: number) => void;
  close: () => void;
  retry: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    return () => {
      el?.close();
    };
  }, []);
  // A chapter may finish loading after its dialog was opened.
  useEffect(() => {
    if (
      p.selection.firstAvailable &&
      p.entries.length &&
      !p.entries.includes(p.selection.verse)
    )
      p.onSelect(p.entries[0]!);
  }, [p.entries, p.selection.verse, p.selection.firstAvailable]);
  const r = p.record?.research;
  const selected = p.selection.decision;
  return (
    <dialog
      ref={dialog}
      className="sb-greek-study"
      aria-label="Greek translation study"
      onClose={p.close}
      onClick={(e: MouseEvent) => {
        if (e.target === dialog.current) {
          const box = dialog.current!.getBoundingClientRect();
          if (
            e.clientX < box.left ||
            e.clientX > box.right ||
            e.clientY < box.top ||
            e.clientY > box.bottom
          )
            p.close();
        }
      }}
    >
      <header>
        <div>
          <small>RBS-1 Greek study</small>
          <h2>
            {p.book} {p.chapter}
            {r || !p.selection.firstAvailable ? ":" + p.selection.verse : ""}
          </h2>
        </div>
        <button
          type="button"
          className="sb-study-close"
          aria-label="Close Greek study"
          onClick={p.close}
        >
          ×
        </button>
      </header>
      {p.loading ? (
        <p role="status">Checking the signed chapter record…</p>
      ) : !r ? (
        <section>
          <p role="status">
            {p.failed
              ? "Seed could not verify the Greek study for this chapter."
              : "A signed Greek study for the wording on this page is not available yet."}
          </p>
          {p.entries.length > 0 && (
            <button type="button" onClick={() => p.onSelect(p.entries[0]!)}>
              Open the study for verse {p.entries[0]}
            </button>
          )}
          <button type="button" onClick={p.retry}>
            Check again
          </button>
        </section>
      ) : (
        <>
          <label className="sb-study-select">
            Verse{" "}
            <select
              aria-label="Verse"
              value={p.selection.verse}
              onChange={(e) => p.onSelect(Number(e.currentTarget.value))}
            >
              {p.entries.map((n) => (
                <option value={n} key={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <blockquote className="sb-study-english">{p.record!.text}</blockquote>
          <TranslationNotes notes={p.record!.notes} research={r} />
          <p className="sb-study-original" lang="grc">
            {r.greek.map((w) => w.text).join(" ")}
          </p>
          <WordChoices
            key={p.selection.verse + "." + String(p.selection.word)}
            research={r}
            initial={p.selection.word}
          />
          {selected !== undefined && (
            <button type="button" onClick={() => p.onSelect(p.selection.verse)}>
              Show all Greek decisions
            </button>
          )}
          {r.greekDecisions.map(
            (d, i) =>
              (selected === undefined || selected === i) && (
                <Decision key={i} research={r} decision={d} />
              )
          )}
          {r.sourceLink && <SourceLink link={r.sourceLink} />}
          {r.readback && (
            <details className="sb-study-section">
              <summary>English readback</summary>
              <p>
                An independent reader recorded what the English wording conveys.
                The harness then compared those observations with the Greek.
              </p>
              {r.readback.observations.map((o, i) => (
                <figure key={i}>
                  <blockquote>{o.quote}</blockquote>
                  <figcaption>
                    {o.conveys}
                    {r.readback?.observed
                      .filter((r) => r.item === i + 1)
                      .map((r, j) => (
                        <small key={j}>
                          Greek check · {r.verdict} · {r.reason}
                        </small>
                      ))}
                  </figcaption>
                </figure>
              ))}
              {r.readback.required.length > 0 && (
                <>
                  <h4>Greek requirements</h4>
                  <ul>
                    {r.readback.required.map((row, i) => (
                      <li key={i}>
                        {row.verdict} · {row.reason}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </details>
          )}
          <IndependentReview research={r} />
          <MechanicalChecks research={r} />
          <footer>
            Seed verified this study and its English wording against the signed
            RBS-1 chapter release.
          </footer>
        </>
      )}
    </dialog>
  );
}
