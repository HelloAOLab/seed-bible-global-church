import { useEffect, useRef, useState } from "preact/hooks";
import { A2A_BASE } from "../../api";
import { useI18n } from "../../i18n";
import type { ReaderState } from "../../state";
import "./scripture-ask.css";

import { readAskStream, type Intent } from "./scripture-ask-stream";

type Turn = {
  question: string;
  intent?: Intent;
  answer?: string;
  reason?: string;
  status?: string;
  passages?: string[];
  error?: string;
};
function IntentChips({ intent }: { intent: Intent }) {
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
    { title: t("ask-focus"), values: intent.aspects.map(label) },
    ...(["person", "place", "word", "action"] as const).map((kind) => ({
      title: {
        person: t("ask-mention-person"),
        place: t("ask-mention-place"),
        word: t("ask-mention-word"),
        action: t("ask-mention-action"),
      }[kind],
      values: intent.mentions.filter((m) => m.kind === kind).map((m) => m.text),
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
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function submit() {
    const session = state.session.value;
    const text = question.trim();
    if (!session || !text || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setTurns((list) => [...list, { question: text }]);
    setBusy(true);
    setQuestion("");
    const update = (patch: Partial<Turn>) => {
      if (!controller.signal.aborted)
        setTurns((list) =>
          list.map((turn, i) =>
            i === list.length - 1 ? { ...turn, ...patch } : turn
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
          locale: language,
        }),
        signal: controller.signal,
      });
      if (!res.ok || !res.body)
        throw Error(
          ((await res.json().catch(() => null)) as { error?: string } | null)
            ?.error ?? t("ask-unavailable")
        );
      await readAskStream(res.body, (event) => {
        if (event.event === "intent") update({ intent: event.intent });
        else if (event.ok || event.reason)
          update({
            answer: event.answer,
            reason: event.reason,
            status: event.status,
            passages: event.passages,
          });
        else update({ error: event.answer });
      });
    } catch (err) {
      update({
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
          <article key={i}>
            <h3 className="sb-ask-question">{turn.question}</h3>
            {turn.intent && <IntentChips intent={turn.intent} />}
            {turn.answer && <p className="sb-ask-answer">{turn.answer}</p>}
            {turn.status === "partial" && <p>{t("ask-partial")}</p>}
            {turn.reason && turn.reason !== "relation-unattested" && (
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
            {!busy && (
              <button
                className="sb-ask-revise"
                onClick={() => {
                  setQuestion(turn.question);
                  input.current?.focus();
                }}
              >
                {t("ask-revise")}
              </button>
            )}
          </article>
        ))}
        {busy && (
          <p role="status">
            {turns.at(-1)?.intent ? t("ask-reading") : t("ask-interpreting")}
          </p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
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
            placeholder={t("ask-placeholder")}
            onInput={(e) => setQuestion(e.currentTarget.value)}
          />
          <button type="submit" disabled={busy || !question.trim()}>
            {t("ask-scripture-menu")}
          </button>
        </form>
      </div>
    </section>
  );
}
