import { useEffect, useRef, useState } from "preact/hooks";
import { A2A_BASE } from "../../api";
import { useI18n } from "../../i18n";
import type { ReaderState } from "../../state";
import "./scripture-ask.css";
import { AskGreekPreview } from "./AskGreekPreview";
import { GreekEvidence } from "./AskGreek";
import { useAskMicrophone } from "./useAskMicrophone";
import { AskDiagnostics } from "./AskDiagnostics";

import {
  askEventPatch,
  askPhase,
  readAskStream,
  type AskTurn,
  type AskEvent,
  type Intent,
} from "./scripture-ask-stream";

type Turn = AskTurn;
/** The latest orchestration (additive typed plan, passage finder, memory step); other callers keep the default. */
const ORCHESTRATION = "plan+tools";
const conversations = new WeakMap<object, Turn[]>();
function IntentChips({
  intent,
  explore,
  busy,
}: {
  intent: Intent;
  explore: (q: string) => void;
  busy: boolean;
}) {
  const { t } = useI18n();
  const labels: Record<string, string> = {
    says: t("ask-chip-says"),
    speaker: t("ask-chip-speaker"),
    word: t("ask-chip-word"),
    disputed: t("ask-chip-disputed"),
    parallel: t("ask-chip-parallel"),
    apply: t("ask-chip-apply"),
    "uses-scripture": t("ask-chip-uses-scripture"),
    "search-writings": t("ask-chip-search-writings"),
    "people-index": t("ask-chip-people-index"),
    "conversation-passages": t("ask-chip-conversation"),
    "scene-index": t("ask-chip-scenes"),
    "person-history": t("ask-chip-timeline-index"),
    "section-index": t("ask-chip-section-index"),
    "verse-text": t("ask-chip-verse-text"),
    "source-tokens": t("ask-chip-source-tokens"),
    "source-senses": t("ask-chip-source-senses"),
    "source-syntax": t("ask-chip-source-syntax"),
    "source-discourse": t("ask-chip-source-discourse"),
    "source-obligations": t("ask-chip-source-obligations"),
    "context-verses": t("ask-chip-context-verses"),
    "ancient-writing": t("ask-chip-ancient-writing"),
    "ot-quotation": t("ask-chip-ot-quotation"),
    "greek-ot-usage": t("ask-chip-greek-ot-usage"),
    "discourse-review": t("ask-chip-discourse-review"),
    parallels: t("ask-chip-parallels"),
    "writing-index": t("ask-scope-writing-index"),
    "story-state": t("ask-chip-story-state"),
    "kb-fact": t("ask-chip-kb-fact"),
  };
  const label = (id: string) => labels[id] ?? id.replaceAll("-", " ");
  const role = intent.requestedRole;
  const roleLabels: Record<string, string> = {
    comitative: t("ask-role-comitative"),
    agent: t("ask-role-agent"),
    patient: t("ask-role-patient"),
    recipient: t("ask-role-recipient"),
    addressee: t("ask-role-addressee"),
    experiencer: t("ask-role-experiencer"),
  };
  const groups = [
    ...(intent.situationRequest
      ? [
          {
            title:
              intent.situationRequest.kind === "condition"
                ? t("ask-condition")
                : intent.situationRequest.kind === "person-history"
                  ? t("ask-person-history")
                  : t("ask-event-location"),
            values: [intent.situationRequest.wording],
          },
        ]
      : []),
    ...(intent.recordLookup
      ? [
          {
            title:
              intent.recordLookup.kind === "personal-relation"
                ? t("ask-relationship")
                : t("ask-group-members"),
            values: [intent.recordLookup.wording],
          },
        ]
      : []),
    ...(role
      ? [
          {
            title: t("ask-looking-for"),
            values: [
              roleLabels[role.notation] ?? role.label,
              "“" + role.wording + "”",
            ],
          },
        ]
      : []),
    ...(intent.conversationSubject
      ? [
          {
            title: t("ask-conversation-subject"),
            values: [intent.conversationSubject],
          },
        ]
      : []),
    { title: t("ask-focus"), values: intent.aspects.map(label) },
    ...(["person", "place", "word", "action"] as const).map((kind) => ({
      title: {
        person: t("ask-mention-person"),
        place: t("ask-mention-place"),
        word: t("ask-mention-word"),
        action: t("ask-mention-action"),
      }[kind],
      values: intent.mentions
        .filter(
          (m) =>
            m.kind === kind &&
            !(kind === "action" && intent.situationRequest?.wording === m.text)
        )
        .map((m) => m.text),
    })),
    {
      title: t("ask-scope"),
      values: intent.references.length
        ? intent.references
        : [label(intent.scope)],
    },
    { title: t("ask-evidence-needed"), values: intent.requires.map(label) },
  ];
  return (
    <section className="sb-ask-intent" aria-label={t("ask-understood")}>
      <h3>{t("ask-understood")}</h3>
      <dl>
        {groups
          .filter((g) => g.values.length)
          .map((g) => (
            <div key={g.title}>
              <dt>{g.title}</dt>
              <dd>
                {g.values.map((v) => (
                  <span key={v} className="sb-ask-chip">
                    {v}
                  </span>
                ))}
              </dd>
            </div>
          ))}
      </dl>
      {!!intent.relatedPeople?.length && (
        <div className="sb-ask-related">
          <strong>{t("ask-related-person")}</strong>{" "}
          {intent.relatedPeople.map((p) => (
            <button
              key={p.subject}
              disabled={busy}
              className="sb-ask-choice"
              title={p.work}
              onClick={() => explore(p.question)}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}
      {!!intent.ontologyClasses.length && (
        <details>
          <summary>{t("ask-ontology")}</summary>
          <ul>
            {intent.ontologyClasses.map((iri) => (
              <li key={iri}>
                <code>{iri}</code>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

export function ScriptureAskPane({ state }: { state: ReaderState }) {
  const { t, language } = useI18n();
  const [question, setQuestion] = useState("");
  const [dictated, setDictated] = useState(false);
  const mic = useAskMicrophone(language, (text) => {
    setDictated(true);
    setQuestion(text);
  });
  const [autoSpeak, setAutoSpeak] = useState(false);
  const voiceChoice = useRef(false);
  const [playing, setPlaying] = useState<number | null>(null);
  const speechOwner = useRef<number | null>(null);
  const voice = state.tts.canSpeakLanguage("grc")
    ? "grc"
    : state.tts.canSpeakLanguage("el-GR")
      ? "el-GR"
      : null;
  function stopReading() {
    if (speechOwner.current !== null) state.tts.stop();
    speechOwner.current = null;
    setPlaying(null);
  }
  function speak(text: string, index: number) {
    if (!voice || mic.isActive()) return;
    state.playback.value.pause();
    speechOwner.current = index;
    setPlaying(index);
    try {
      state.tts.speak([{ number: 0, text }], {
        lang: voice,
        onFinished: () => {
          speechOwner.current = null;
          setPlaying(null);
        },
      });
    } catch {
      stopReading();
    }
  }
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const owner = state.session.value!;
  const [turns, setTurns] = useState<Turn[]>(
    () => conversations.get(owner) ?? []
  );
  useEffect(() => {
    conversations.set(
      owner,
      turns
        .filter(
          (turn, i) =>
            (turn.answer || turn.error) &&
            !(active.current && i === turns.length - 1)
        )
        .slice(-12)
    );
  }, [owner, turns, busy]);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (mic.listening && input.current)
      input.current.scrollTop = input.current.scrollHeight;
  }, [mic.listening, question]);
  const article = useRef<HTMLElement>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      if (speechOwner.current !== null) state.tts.stop();
    },
    []
  );
  useEffect(() => {
    if (busy) article.current?.scrollIntoView?.({ block: "start" });
  }, [turns.length]);
  // A once-a-second tick while a question runs, for the elapsed time on the progress line.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!busy) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [busy]);

  async function submit(next?: string) {
    const session = state.session.value;
    const text = (next ?? question).trim();
    if (!session || !text || active.current || mic.isActive()) return;
    stopReading();
    const controller = new AbortController();
    active.current = controller;
    setTurns((list) => [...list, { question: text, startedAt: Date.now() }]);
    setDictated(false);
    setBusy(true);
    setQuestion("");
    const update = (patch: Partial<Turn> | ((turn: Turn) => Partial<Turn>)) => {
      if (!controller.signal.aborted)
        setTurns((list) =>
          list.map((turn, i) =>
            i === list.length - 1
              ? {
                  ...turn,
                  ...(typeof patch === "function" ? patch(turn) : patch),
                }
              : turn
          )
        );
    };
    try {
      const res = await fetch(A2A_BASE + "/scripture/ask", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + session.token,
        },
        body: JSON.stringify({
          question: text,
          history: turns
            .filter((v) => v.intent)
            .slice(-4)
            .map((v) => v.question),
          receipts: turns
            .filter((v) => v.continuation)
            .slice(-4)
            .map((v) => v.continuation),
          locale: language,
          orchestration: ORCHESTRATION,
          diagnostics: true,
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body)
        throw Error(
          ((await res.json().catch(() => null)) as { error?: string } | null)
            ?.error ?? t("ask-unavailable")
        );
      let final: Extract<AskEvent, { event: "answer" }> | undefined;
      await readAskStream(res.body, (event) => {
        if (event.event === "answer") final = event;
        update((turn) => askEventPatch(event, Date.now(), turn));
      });
      // A ready result can still be withdrawn. Only a completed turn may start the device voice.
      if (
        !controller.signal.aborted &&
        final?.ok &&
        final.greekAnswer &&
        autoSpeak &&
        document.visibilityState !== "hidden"
      )
        speak(final.greekAnswer, turns.length);
    } catch (err) {
      update({
        answer: undefined,
        greekAnswer: undefined,
        error: err instanceof Error ? err.message : t("ask-unavailable"),
      });
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  return (
    <section
      className="sb-pane sb-scripture-ask"
      aria-label={t("ask-scripture-title")}
    >
      <header className="sb-pane-header">
        <h2>{t("ask-scripture-title")}</h2>
        <button
          className="sb-pane-close"
          aria-label={t("close", { defaultValue: "Close" })}
          onClick={() => {
            state.ui.pane.value = "none";
          }}
        >
          <span className="material-symbols-outlined">close</span>
        </button>
      </header>
      <div className="sb-ask-content">
        {turns.map((turn, i) => (
          <article key={i} ref={i === turns.length - 1 ? article : undefined}>
            <h3 className="sb-ask-question">{turn.question}</h3>
            <GreekEvidence
              turn={turn}
              active={busy && i === turns.length - 1}
            />
            {turn.greekAnswer && (
              <div className="sb-ask-koine sb-ask-reply">
                <h4>{t("ask-greek-answer")}</h4>
                <p lang="grc" dir="ltr">
                  {turn.greekAnswer}
                </p>
                {voice ? (
                  <button
                    className="sb-ask-pill"
                    type="button"
                    disabled={busy || mic.listening}
                    onClick={() =>
                      playing === i && state.tts.isSpeaking.value
                        ? stopReading()
                        : speak(turn.greekAnswer!, i)
                    }
                  >
                    <span
                      className="material-symbols-outlined"
                      aria-hidden="true"
                    >
                      {playing === i && state.tts.isSpeaking.value
                        ? "stop"
                        : "volume_up"}
                    </span>
                    {playing === i && state.tts.isSpeaking.value
                      ? t("ask-stop-voice")
                      : t("ask-play-voice")}
                  </button>
                ) : (
                  <small>{t("ask-no-voice")}</small>
                )}
              </div>
            )}
            {turn.answer && (
              <>
                {turn.greekAnswer && (
                  <h4 className="sb-ask-locale">
                    {language.startsWith("es")
                      ? t("ask-answer-spanish")
                      : t("ask-answer-english")}
                  </h4>
                )}
                <p className="sb-ask-answer">{turn.answer}</p>
              </>
            )}
            {turn.intent && (
              <details className="sb-ask-details">
                <summary>{t("ask-understood")}</summary>
                <IntentChips
                  intent={turn.intent}
                  busy={busy || mic.listening}
                  explore={(q) => void submit(q)}
                />
              </details>
            )}
            {!!turn.openAspects?.length && (
              <p>
                {t("ask-aspects-open")} {turn.openAspects.join(", ")}
              </p>
            )}
            {!!turn.comparisons?.length && (
              <section aria-label={t("ask-writing-matches")}>
                <h4>{t("ask-writing-matches")}</h4>
                <p>{t("ask-writing-context")}</p>
                {turn.comparisons.map((w) => (
                  <details key={w.locator}>
                    <summary>
                      {w.locator} · {w.period}
                    </summary>
                    <p lang="grc">{w.quote}</p>
                    <p>
                      {w.attribution} · {w.licence}
                    </p>
                  </details>
                ))}
              </section>
            )}
            {turn.reason &&
              !["relation-unattested", "joint-event-unverified"].includes(
                turn.reason
              ) && (
                <p>
                  {t("ask-gap")}{" "}
                  {turn.reason === "no-bounded-source-locus"
                    ? t("ask-gap-no-bounded-source-locus")
                    : turn.reason === "canonical-coverage-missing"
                      ? t("ask-gap-canonical-coverage-missing")
                      : turn.reason.replaceAll("-", " ")}
                </p>
              )}
            {!!turn.passages?.length && (
              <p>
                <strong>{t("ask-records")}</strong> {turn.passages.join(" · ")}
              </p>
            )}
            {turn.error && <p role="alert">{turn.error}</p>}
            {turn.diagnostics !== undefined && (
              <AskDiagnostics trace={turn.diagnostics} />
            )}
            {!busy &&
              !mic.listening &&
              turn.followUps?.map((q) => (
                <button
                  className="sb-ask-choice"
                  onClick={() => void submit(q)}
                  key={q}
                >
                  {q}
                </button>
              ))}
            {!busy && !mic.listening && (
              <button
                className="sb-ask-revise"
                onClick={() => {
                  setDictated(false);
                  setQuestion(turn.question);
                  input.current?.focus();
                }}
              >
                {t("ask-revise")}
              </button>
            )}
          </article>
        ))}
        {busy &&
          (() => {
            const last = turns.at(-1);
            const phase = last ? askPhase(last) : "interpreting";
            const seconds = last?.startedAt
              ? Math.max(0, Math.round((now - last.startedAt) / 1000))
              : 0;
            return (
              <p role="status" className="sb-ask-progress">
                {last?.rendering && !last.answer
                  ? t("ask-composing")
                  : phase === "finishing"
                    ? t("ask-finishing")
                    : phase === "reading"
                      ? t("ask-reading")
                      : t("ask-interpreting")}{" "}
                <span aria-hidden="true">
                  · {t("ask-elapsed", { seconds })}
                </span>
              </p>
            );
          })()}
        {turns.length > 0 && !busy && !mic.listening && (
          <button
            className="sb-ask-revise"
            onClick={() => {
              stopReading();
              setTurns([]);
              setDictated(false);
              setQuestion("");
              input.current?.focus();
            }}
          >
            {t("ask-new-conversation")}
          </button>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (mic.listening) mic.stop((text) => void submit(text));
            else void submit();
          }}
        >
          <label for="sb-scripture-question">
            {turns.length ? t("ask-followup") : t("ask-question-label")}
          </label>
          <textarea
            id="sb-scripture-question"
            ref={input}
            rows={3}
            maxLength={2000}
            value={question}
            readOnly={mic.listening}
            placeholder={t("ask-placeholder")}
            onInput={(e) => {
              setDictated(false);
              setQuestion(e.currentTarget.value);
            }}
          />
          {dictated && question.trim() && !busy && (
            <AskGreekPreview
              text={question.trim()}
              token={owner.token}
              listening={mic.listening}
            />
          )}
          <div className="sb-ask-actions">
            {mic.supported && (
              <button
                type="button"
                className="sb-ask-pill"
                aria-pressed={mic.listening}
                disabled={busy || mic.sending}
                onClick={() => {
                  if (mic.listening) {
                    mic.stop();
                    return;
                  }
                  stopReading();
                  state.playback.value.pause();
                  if (voice && !voiceChoice.current) setAutoSpeak(true);
                  mic.start(question);
                }}
              >
                <span className="material-symbols-outlined" aria-hidden="true">
                  {mic.listening ? "stop_circle" : "mic"}
                </span>
                {mic.listening ? t("ask-mic-stop") : t("ask-mic-start")}
              </button>
            )}
            {mic.listening && (
              <button
                type="button"
                className="sb-ask-revise"
                onClick={() => {
                  mic.cancel();
                  setDictated(false);
                }}
              >
                {t("ask-mic-cancel")}
              </button>
            )}
            <button
              type="submit"
              disabled={busy || mic.sending || !question.trim()}
            >
              {t("ask-scripture-menu")}
            </button>
          </div>
          {mic.listening && <span role="status">{t("ask-listening")}</span>}
          {mic.problem && (
            <span role="alert">
              {mic.problem === "limit"
                ? t("ask-mic-limit")
                : mic.problem === "permission"
                  ? t("ask-mic-permission")
                  : mic.problem === "empty"
                    ? t("ask-mic-empty")
                    : t("ask-mic-failed")}
            </span>
          )}
          <small>
            {mic.supported ? t("ask-mic-note") : t("ask-mic-unavailable")}
          </small>
          {voice && (
            <label className="sb-ask-auto">
              <input
                type="checkbox"
                checked={autoSpeak}
                disabled={busy}
                onChange={(e) => {
                  voiceChoice.current = true;
                  setAutoSpeak(e.currentTarget.checked);
                }}
              />
              {t("ask-auto-voice")}
            </label>
          )}
          {voice === "el-GR" && <small>{t("ask-voice-pronunciation")}</small>}
        </form>
      </div>
    </section>
  );
}
