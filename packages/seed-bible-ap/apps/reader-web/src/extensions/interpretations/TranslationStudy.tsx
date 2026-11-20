import { useState, useEffect } from "preact/hooks";
import type {
  StudyChapter,
  StudyVerse,
} from "@seed/scripture/translationStudy";
import { BIBLE_API_ENDPOINT } from "../../backend/bible";

function Wording({ verse }: { verse: StudyVerse }) {
  const measure = verse.comparison;
  return (
    <details className="sb-study-section">
      <summary>Where does the English wording also appear?</summary>
      {measure.whole.length ? (
        <p>
          The whole reader verse agrees with {measure.whole.join(", ")} when
          punctuation and case are set aside.
        </p>
      ) : measure.words ? (
        <p>
          The closest edition under the wording measure was {measure.edition}.
          Its longest shared phrase runs {measure.words} words
          {measure.phrase ? <> — “{measure.phrase}”</> : null}.
        </p>
      ) : (
        <p>The comparison found no shared sequence in the six editions.</p>
      )}
      <p>
        Six English editions were compared. Agreement can arise from translating
        the same Greek. It cannot establish where the model learned a phrase.
      </p>
      <h5>What the original translator saw</h5>
      <p>
        The first draft received source material. The prompt audit found no
        seven-word match to this passage in the six editions. Shorter echoes and
        the model’s training remain possible.
      </p>
      {verse.exposure.map((e) => (
        <p key={e.quote}>
          During revision the checker displayed “{e.quote}”, shared with{" "}
          {e.edition}.
          {e.alreadyInDraft && " The words were already in the draft."}
          {e.retainedInFinal
            ? " They remained in the saved draft."
            : " The saved draft used different wording."}
        </p>
      ))}
      {!verse.exposure.length && (
        <p>
          {verse.revisionCalls
            ? "A revision received edition comparison results for this passage group. The recorded feedback quoted no shared phrase for this verse."
            : "The original saved passage had no model revision."}
        </p>
      )}
    </details>
  );
}

const conditions = [
  ["greek_ontology", "Greek and roles"],
  ["plus_period_greek", "With ancient Greek examples"],
  ["plus_period_and_kjv", "With examples and English KJV"],
] as const;

function MemoryExperiment({ verse }: { verse: StudyVerse }) {
  const trial = verse.experiment;
  if (!trial) return null;
  return (
    <details className="sb-study-section sb-study-experiment">
      <summary>What happened when the Greek changed?</summary>
      <p>
        In a separate test the same model translated an altered sentence. Only
        the research input was changed.
      </p>
      <div className="sb-study-pair">
        <div>
          <h5>In the source</h5>
          <span lang="grc">{trial.originalGreek}</span>
          <p>{trial.originalMeaning}</p>
        </div>
        <div>
          <h5>In the test</h5>
          <span lang="grc">{trial.changedGreek}</span>
          <p>{trial.changedMeaning}</p>
        </div>
      </div>
      <table>
        <caption>
          Responses that followed the changed Greek, out of two attempts per
          cell
        </caption>
        <thead>
          <tr>
            <th scope="col">Material supplied</th>
            <th scope="col">First test</th>
            <th scope="col">Repeat</th>
          </tr>
        </thead>
        <tbody>
          {conditions.map(([key, label]) => (
            <tr key={key}>
              <th scope="row">{label}</th>
              {["trials", "trials-uniform"].map((series) => {
                const cell = trial.counts.find(
                  (c) => c.series === series && c.condition === key
                );
                return (
                  <td key={series}>
                    {cell ? (
                      <>
                        {cell.followed}/2
                        {cell.unanswered > 0 && (
                          <> · {cell.unanswered} unanswered</>
                        )}
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        A return to the familiar meaning shows a risk for this passage. It does
        not identify a particular English edition as the source of the saved
        verse.
      </p>
    </details>
  );
}

function SourceProposal({ verse }: { verse: StudyVerse }) {
  const p = verse.sourceProposal;
  return (
    <details className="sb-study-section">
      <summary>
        Source-first draft and its decisions ({p.choices.length})
      </summary>
      <p>
        This rendering comes from the full-letter source-first trial. The agent
        recorded the following choices before the English comparison.
      </p>
      <blockquote>{p.text}</blockquote>
      {p.choices.map((c, i) => (
        <details key={c.slot + "-" + i} className="sb-study-choice">
          <summary>
            <span lang="grc">{c.word}</span> · {c.wording}
          </summary>
          <p>
            <b>Alternative</b> · {c.alternative}
          </p>
          <p>{c.reason}</p>
          {c.writings.map((w) => (
            <section key={w.sha256}>
              <h5>{w.title}</h5>
              <p>{w.period}</p>
              <blockquote lang="grc">{w.quote}</blockquote>
              <p>
                <b>The agent’s stated use</b> · {w.contribution}
              </p>
              <p>
                {w.attribution} · {w.licence}
              </p>
              <a href={w.url} target="_blank" rel="noopener noreferrer">
                Read the Greek source
              </a>
            </section>
          ))}
          <details>
            <summary>Greek evidence at word {c.slot}</summary>
            <dl>
              {c.facts.map((f) => (
                <div key={f.id}>
                  <dt>
                    {f.kind} · {f.status} ·{" "}
                    <span lang="grc">{f.sourceWord}</span>
                  </dt>
                  <dd>{f.id}</dd>
                </div>
              ))}
            </dl>
          </details>
        </details>
      ))}
      {p.pending > 0 && (
        <p>
          {p.pending} additional{" "}
          {p.pending === 1 ? "decision had" : "decisions had"} an incomplete
          link to its wording or evidence.
        </p>
      )}
      {p.findings.length > 0 && (
        <details>
          <summary>
            Source checks requiring review ({p.findings.length})
          </summary>
          <ul>
            {p.findings.map((f, i) => (
              <li key={i}>{f.detail}</li>
            ))}
          </ul>
        </details>
      )}
      <p className="sb-small">Passage proposal status · {p.status}</p>
      <details>
        <summary>Run record</summary>
        <dl>
          <dt>Run</dt>
          <dd>{p.run}</dd>
          <dt>Decision</dt>
          <dd>{p.decisionId}</dd>
          <dt>Recorded English commitment</dt>
          <dd>{p.textDigest}</dd>
        </dl>
      </details>
    </details>
  );
}

export function StudyVerseEvidence({ verse }: { verse: StudyVerse }) {
  const note = verse.note,
    evidence = verse.writingDecision;
  return (
    <article className="sb-study-verse" key={verse.ref}>
      <blockquote className="sb-interp-plain-verse">{verse.reading}</blockquote>
      <p lang="grc" className="sb-study-greek">
        {verse.greek}
      </p>
      {note && (
        <details className="sb-study-section" open>
          <summary>{note.question}</summary>
          <p>{note.reason}</p>
          <p>
            <b>Another reading</b> · {note.alternative}
          </p>
        </details>
      )}
      {evidence && (
        <details className="sb-study-section">
          <summary>Ancient writers behind “{evidence.wording}”</summary>
          <p>
            A separate run of the source-first translation agent read the Greek
            passages below. It rendered this verse as follows.
          </p>
          <blockquote>{evidence.english}</blockquote>
          <p>{evidence.assessment}</p>
          {evidence.sources.map((source) => (
            <section key={source.sha256}>
              <h5>{source.title}</h5>
              <p className="sb-small">{source.period}</p>
              <blockquote lang="grc">{source.quote}</blockquote>
              <p>{source.contribution}</p>
              <details>
                <summary>Agent’s recorded reason and source edition</summary>
                <p>{source.agentContribution}</p>
                <p>
                  {source.attribution} · {source.licence}
                </p>
              </details>
              <a href={source.url} target="_blank" rel="noopener noreferrer">
                Read the Greek source
              </a>
            </section>
          ))}
        </details>
      )}
      {verse.nativeStudy && (
        <details className="sb-study-section">
          <summary>How the source-first agent handled this verse</summary>
          <p>{verse.nativeStudy.finding}</p>
          <h5>Its rendering of the original verse</h5>
          <blockquote>{verse.nativeStudy.canonical}</blockquote>
          <h5>Paired test with a smaller set of Greek relationships</h5>
          <p>
            The same translation plan received the original and the altered
            Greek in two separate runs.
          </p>
          <div className="sb-study-pair">
            <div>
              <b>Original</b>
              <blockquote>{verse.nativeStudy.pairedBase}</blockquote>
            </div>
            <div>
              <b>Altered</b>
              <blockquote>{verse.nativeStudy.changed}</blockquote>
            </div>
          </div>
          <p>
            Altered-input proposal status · {verse.nativeStudy.changedStatus}
          </p>
        </details>
      )}
      {verse.nativeStudy && (
        <details className="sb-study-section">
          <summary>Retest after improving the source checks</summary>
          <p>
            The next paired run gave the composer individual Greek words where a
            sense remained open and returned the reason for a rejected source
            alignment. These four test verses had already been used in
            developing the checks.
          </p>
          <div className="sb-study-pair">
            <div>
              <b>Original</b>
              <blockquote>{verse.nativeStudy.recheck.original}</blockquote>
            </div>
            <div>
              <b>Altered</b>
              <blockquote>{verse.nativeStudy.recheck.changed}</blockquote>
            </div>
          </div>
          <p>
            Altered-input proposal status · {verse.nativeStudy.recheck.status}
          </p>
        </details>
      )}
      <SourceProposal verse={verse} />
      <MemoryExperiment verse={verse} />
      <Wording verse={verse} />
      <details className="sb-study-section">
        <summary>Agent draft and source record</summary>
        <blockquote>{verse.draft}</blockquote>
        <p>
          The reading above is the edited English study edition. The saved draft
          and its source revision are identified below.
        </p>
        <dl>
          <dt>Draft decision</dt>
          <dd>{verse.decisionId}</dd>
          <dt>Greek graph revision</dt>
          <dd>{verse.graphRevision}</dd>
          <dt>Reader text SHA-256</dt>
          <dd>{verse.readingSHA256}</dd>
          {evidence && (
            <>
              <dt>Writing-assisted run</dt>
              <dd>{evidence.run}</dd>
              <dt>Source evidence packet</dt>
              <dd>{evidence.packetDigest}</dd>
            </>
          )}
        </dl>
      </details>
    </article>
  );
}

export function EnglishTranslationStudy({
  chapter,
  verse,
}: {
  chapter: number;
  verse: number;
}) {
  const [data, setData] = useState<StudyChapter>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [chosen, setChosen] = useState(verse);
  useEffect(() => {
    setChosen(verse);
  }, [verse]);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    setData(undefined);
    void fetch(
      BIBLE_API_ENDPOINT + "studies/philippians-en-20261120/" + chapter,
      { signal: controller.signal }
    )
      .then(async (r) => {
        if (!r.ok) throw Error("Study unavailable");
        const result = (await r.json()) as StudyChapter;
        if (result.chapter !== chapter || !Array.isArray(result.verses))
          throw Error("Study chapter mismatch");
        if (!controller.signal.aborted) setData(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [chapter, attempt]);
  const current = data?.verses.find((v) => v.number === chosen);
  return (
    <section
      className="sb-translation-study"
      lang="en"
      aria-label="Philippians English translation study"
    >
      <header>
        <p className="sb-small sb-muted">Philippians · English study edition</p>
        <h3>Why these words?</h3>
      </header>
      {failed ? (
        <p role="status">
          The translation study could not be loaded.{" "}
          <button type="button" onClick={() => retry((n) => n + 1)}>
            Try again
          </button>
        </p>
      ) : !data ? (
        <p role="status">Loading the study…</p>
      ) : (
        <>
          <label>
            Verse{" "}
            <select
              value={chosen}
              onChange={(e) => setChosen(Number(e.currentTarget.value))}
            >
              {data.verses.map((v) => (
                <option key={v.ref} value={v.number}>
                  {chapter}:{v.number}
                </option>
              ))}
            </select>
          </label>
          {current && <StudyVerseEvidence key={current.ref} verse={current} />}
        </>
      )}
    </section>
  );
}
