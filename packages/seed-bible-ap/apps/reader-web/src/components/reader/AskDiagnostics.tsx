import { AskRunProvenance } from "./AskRunProvenance";
import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { useI18n, type T } from "../../i18n";
import {
  describeRun,
  durationText,
  groupRows,
  isRunDiagnostics,
  memoryKeysText,
  versesText,
  wayLabel,
  type DiagnosticStage,
  type DiagnosticStep,
  type DiagnosticWay,
  type GroupResearch,
  type ModelCall,
  type RunDiagnostics,
  type StageId,
  type WayStatus,
} from "./askDiagnostics";

function stageLabel(t: T, id: StageId): string {
  return {
    playbook: t("ask-diag-stage-playbook"),
    lift: t("ask-diag-stage-lift"),
    lookups: t("ask-diag-stage-lookups"),
    "plan-choice": t("ask-diag-stage-plan-choice"),
    dedicated: t("ask-diag-stage-dedicated"),
    "typed-plan": t("ask-diag-stage-typed-plan"),
    "passage-finder": t("ask-diag-stage-passage-finder"),
    reader: t("ask-diag-stage-reader"),
    claims: t("ask-diag-stage-claims"),
    writer: t("ask-diag-stage-writer"),
    check: t("ask-diag-stage-check"),
    unattributed: t("ask-diag-stage-unattributed"),
    outcome: t("ask-diag-stage-outcome"),
  }[id];
}
function stageStatus(t: T, s: DiagnosticStage["status"]): string {
  return {
    done: t("ask-diag-status-done"),
    skipped: t("ask-diag-status-skipped"),
    failed: t("ask-diag-status-failed"),
    "not-reached": t("ask-diag-status-not-reached"),
  }[s];
}
function wayStatus(t: T, s: WayStatus): string {
  return {
    found: t("ask-diag-way-status-found"),
    "tried-nothing": t("ask-diag-way-status-tried-nothing"),
    "not-tried": t("ask-diag-way-status-not-tried"),
    "not-configured": t("ask-diag-way-status-not-configured"),
  }[s];
}
// Status is carried by a glyph and its words, never by colour alone.
const stageIcon = {
  done: "check_circle",
  skipped: "remove_circle_outline",
  failed: "cancel",
  "not-reached": "radio_button_unchecked",
};
const wayIcon = {
  found: "check_circle",
  "tried-nothing": "cancel",
  "not-tried": "remove_circle_outline",
  "not-configured": "block",
};

function Actor({ actor }: { actor: DiagnosticStage["actor"] }) {
  const { t } = useI18n();
  const model = actor !== "code";
  return (
    <span className={"sb-diag-actor " + (model ? "is-model" : "is-code")}>
      <span className="material-symbols-outlined" aria-hidden="true">
        {model ? "smart_toy" : "code"}
      </span>
      {actor === "code"
        ? t("ask-diag-code")
        : actor === "model"
          ? t("ask-diag-model")
          : t("ask-diag-code-model")}
    </span>
  );
}

function Facts({ rows }: { rows: [string, ComponentChildren][] }) {
  const shown = rows.filter(
    ([, v]) => v !== null && v !== undefined && v !== ""
  );
  return (
    <dl className="sb-diag-facts">
      {shown.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
const list = (xs: readonly string[] | undefined) =>
  xs?.length ? xs.join(", ") : null;

function Calls({ calls }: { calls: ModelCall[] }) {
  const { t } = useI18n();
  if (!calls.length) return null;
  return (
    <div className="sb-diag-calls">
      <h5>{t("ask-diag-model-calls")}</h5>
      <ol>
        {calls.map((c) => (
          <li key={c.seq}>
            <strong>{c.purpose}</strong> <code>{c.name}</code> ·{" "}
            {durationText(c.ms)}
            {c.inputTokens !== null &&
              " · " +
                t("ask-diag-tokens", {
                  input: c.inputTokens,
                  output: c.outputTokens ?? 0,
                })}
            {c.truncated && " · " + t("ask-diag-flag-truncated")}
            {c.correction && " · " + t("ask-diag-flag-retry")}
            {c.codeCheck && " · " + c.codeCheck}
            {c.problem && <div className="sb-diag-muted">{c.problem}</div>}
            {c.error && <div className="sb-diag-muted">{c.error}</div>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** One node of the flow: a button that opens its detail panel. */
function Node(props: {
  id: string;
  label: string;
  actor: DiagnosticStage["actor"];
  status: string;
  icon: string;
  taken: boolean;
  time: string;
  note?: string;
  children: ComponentChildren;
  sub?: ComponentChildren;
}) {
  const [open, setOpen] = useState(false);
  const panel = props.id + "-panel";
  return (
    <li
      className={
        "sb-diag-node " +
        (props.actor === "code" ? "is-code" : "is-model") +
        (props.taken ? " is-taken" : " is-not-taken")
      }
    >
      <button
        type="button"
        className="sb-diag-node-button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen(!open)}
      >
        <span className="sb-diag-node-head">
          <span className="sb-diag-node-label">{props.label}</span>
          <Actor actor={props.actor} />
        </span>
        <span className="sb-diag-node-status">
          <span className="material-symbols-outlined" aria-hidden="true">
            {props.icon}
          </span>
          {props.status}
          {props.time && <span className="sb-diag-time"> · {props.time}</span>}
        </span>
        {props.note && <span className="sb-diag-note">{props.note}</span>}
      </button>
      <div
        id={panel}
        className="sb-diag-panel"
        role="region"
        aria-label={props.label}
        hidden={!open}
      >
        {props.children}
      </div>
      {props.sub}
    </li>
  );
}

function WayDetail({
  way,
  trace,
}: {
  way: DiagnosticWay;
  trace: RunDiagnostics;
}) {
  const { t } = useI18n();
  const m = trace.memory;
  const basis = way.basis as
    | {
        choices?: { verse?: string; reason?: string }[];
        plan?: { obligation?: string };
        tools?: string[];
      }
    | undefined;
  const choices =
    way.way === "checkpoint-leads" && Array.isArray(basis?.choices)
      ? basis.choices
      : [];
  return (
    <>
      <Facts
        rows={[
          ...(way.way === "requested-evidence" && basis?.plan?.obligation
            ? ([
                [t("ask-diag-evidence-obligation"), basis.plan.obligation],
                [t("ask-diag-evidence-tools"), list(basis.tools ?? [])],
              ] as [string, string][])
            : []),
          [t("ask-diag-why"), <code key="r">{way.verdict}</code>],
          ["", way.reason],
          [
            t("ask-diag-proposed"),
            list(way.proposed.map((v) => versesText([v]))),
          ],
          [
            t("ask-diag-handed-over"),
            list(way.handedOver.map((v) => versesText([v]))),
          ],
          [
            t("ask-diag-reopened"),
            list(way.reopened.map((v) => versesText([v]))),
          ],
          [t("ask-diag-time"), durationText(way.ms)],
        ]}
      />
      {!!choices.length && (
        <div>
          <h5>{t("ask-diag-passage-choices")}</h5>
          <ul>
            {choices.map((choice) => (
              <li key={choice.verse}>
                {versesText(choice.verse ? [choice.verse] : [])} ·{" "}
                {choice.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
      {!!way.attempts.length && (
        <div>
          <h5>{t("ask-diag-attempts")}</h5>
          <ol>
            {way.attempts.map((a, i) => (
              <li key={i}>
                {versesText(a.verses)}: <code>{a.verdict}</code> {a.reason}
              </li>
            ))}
          </ol>
        </div>
      )}
      {way.way === "memory-keys" && (
        <Facts
          rows={[
            [t("ask-diag-endpoint"), m.endpoint ?? null],
            [
              t("ask-diag-checkpoint"),
              m.checkpointSha256 ? (
                <code key="s">
                  {m.checkpointSha256.served ??
                    m.checkpointSha256.configured ??
                    "—"}
                </code>
              ) : null,
            ],
            [
              t("ask-diag-prompt"),
              m.prompt ? (
                <span lang="grc" key="p">
                  {m.prompt}
                </span>
              ) : null,
            ],
            [
              t("ask-diag-reply"),
              m.reply !== null ? (
                <span lang="grc" key="y">
                  {m.reply}
                </span>
              ) : null,
            ],
            [t("ask-diag-keys"), m.keys.length ? memoryKeysText(t, m) : null],
            [
              t("ask-diag-dropped"),
              list(m.dropped.map((d) => d.key + " (" + d.reason + ")")),
            ],
            [
              t("ask-diag-time"),
              m.calls.length
                ? m.calls
                    .map((c) => durationText(c.ms) + " · " + c.outcome)
                    .join("; ")
                : null,
            ],
            ["", m.standing],
          ]}
        />
      )}
    </>
  );
}

function StageDetail({
  stage,
  trace,
}: {
  stage: DiagnosticStage;
  trace: RunDiagnostics;
}) {
  const { t } = useI18n();
  const calls = trace.modelCalls.filter((c) =>
    stage.modelCalls.includes(c.seq)
  );
  const d = stage.detail as Record<string, unknown>;
  const rows: [string, ComponentChildren][] = [
    [t("ask-diag-why"), stage.reason ?? null],
  ];
  if (stage.id === "lift")
    rows.push(
      [
        "Koine",
        d.koine ? (
          <span lang="grc" key="k">
            {String(d.koine)}
          </span>
        ) : null,
      ],
      ["", list(d.aspects as string[])]
    );
  if (stage.id === "outcome") {
    rows.push(["", list(trace.outcome.delivered.map((v) => versesText([v])))]);
  }
  // Every timed read of a stage, in the service's own words, with its time and what it found.
  const steps = [
    ...((d.steps as DiagnosticStep[] | undefined) ?? []),
    ...((d.search as DiagnosticStep[] | undefined) ?? []),
  ];
  if (steps.length)
    rows.push([
      t("ask-diag-step-list"),
      list(
        steps.map(
          (r) =>
            r.text +
            " — " +
            (r.ms === null ? "…" : durationText(r.ms)) +
            (r.ok === false ? " ✗" : "") +
            (Object.keys(r.found).length
              ? " (" +
                Object.entries(r.found)
                  .map(([k, v]) => k + ": " + String(v))
                  .join(", ") +
                ")"
              : "")
        )
      ),
    ]);
  const gaps = d.gaps as
    | {
        fromMs: number;
        toMs: number;
        ms: number;
        after: string;
        before: string;
      }[]
    | undefined;
  if (stage.id === "unattributed" && gaps?.length)
    rows.push([
      t("ask-diag-gaps"),
      list(
        gaps.map(
          (g) =>
            durationText(g.ms) +
            " (" +
            durationText(g.fromMs) +
            "–" +
            durationText(g.toMs) +
            "): " +
            g.after +
            " → " +
            g.before
        )
      ),
    ]);
  if (stage.id === "claims")
    for (const c of trace.claims.delivered ?? [])
      rows.push([c.id, c.text + " (" + versesText(c.verses) + ")"]);
  return (
    <>
      <Facts rows={rows} />
      <details className="sb-diag-raw">
        <summary>{t("ask-diag-details")}</summary>
        <pre>{JSON.stringify(stage.detail, null, 2)}</pre>
      </details>
      <Calls calls={calls} />
    </>
  );
}

/** The group research plan's members, one row each, under the stage that ran it. */
export function GroupTable({ group }: { group: GroupResearch }) {
  const { t } = useI18n();
  const rows = groupRows(t, group);
  if (!rows.length) return null;
  const incomplete = [
    ...(group.reads ?? [])
      .filter((r) => r.truncated || r.ok === false)
      .map((r) =>
        r.ok === false
          ? t("ask-diag-group-read-failed", { name: r.name })
          : t("ask-diag-group-read-truncated", { name: r.name, count: r.rows })
      ),
    ...(group.notRead ?? []).map((n) =>
      t("ask-diag-group-not-read", { name: n })
    ),
    ...(group.notes ?? []),
  ];
  const head = {
    member: t("ask-diag-group-col-member"),
    verdict: t("ask-diag-group-col-verdict"),
    how: t("ask-diag-group-col-how"),
    verses: t("ask-diag-group-col-verses"),
    identity: t("ask-diag-group-col-identity"),
  };
  return (
    <div className="sb-diag-group">
      <Facts
        rows={[
          [t("ask-diag-group-groups"), list(group.groups)],
          [t("ask-diag-group-reading"), group.reading ?? null],
        ]}
      />
      <table className="sb-diag-group-table">
        <caption className="sb-diag-muted">
          {t("ask-diag-group-caption")}
        </caption>
        <thead>
          <tr>
            <th scope="col">{head.member}</th>
            <th scope="col">{head.verdict}</th>
            <th scope="col">{head.how}</th>
            <th scope="col">{head.verses}</th>
            <th scope="col">{head.identity}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.name + i}>
              <th scope="row" data-label={head.member}>
                {r.name}
              </th>
              <td data-label={head.verdict}>{r.verdict}</td>
              <td
                data-label={head.how}
                className={
                  r.by || r.events.length || r.verbs.length || r.later
                    ? undefined
                    : "is-empty"
                }
              >
                {[
                  r.by ? t("ask-diag-group-by", { name: r.by }) : null,
                  r.events.length
                    ? r.events.map((e) => "“" + e + "”").join(", ")
                    : null,
                ]
                  .filter(Boolean)
                  .join("; ")}
                {(r.by || r.events.length > 0) && r.verbs.length > 0 && "; "}
                {r.verbs.length > 0 && (
                  <span lang="grc">{r.verbs.join(", ")}</span>
                )}
                {r.later > 0 && (
                  <span className="sb-diag-muted sb-diag-group-later">
                    {t("ask-diag-group-later", { count: r.later })}
                  </span>
                )}
              </td>
              <td
                data-label={head.verses}
                className={
                  "sb-diag-group-verses" + (r.verses ? "" : " is-empty")
                }
              >
                {r.verses}
              </td>
              <td data-label={head.identity} title={r.basis ?? undefined}>
                {r.identity ?? t("ask-diag-group-identity-certain")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!!incomplete.length && (
        <ul className="sb-diag-muted">
          {incomplete.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function RunFlow({ trace }: { trace: RunDiagnostics }) {
  const { t } = useI18n();
  const finder = trace.passageFinder;
  return (
    <ol className="sb-diag-flow" aria-label={t("ask-diag-steps")}>
      {trace.stages.map((s) => {
        const taken = s.status === "done";
        const ways =
          s.id === "passage-finder" && finder.ways.length ? (
            <ol className="sb-diag-ways" aria-label={stageLabel(t, s.id)}>
              {finder.ways.map((w) => (
                <Node
                  key={w.way}
                  id={"sb-diag-way-" + w.order + "-" + trace.totalMs}
                  label={w.order + ". " + wayLabel(t, w.way)}
                  actor={w.way === "memory-keys" ? "code+model" : "code"}
                  status={wayStatus(t, w.status)}
                  icon={wayIcon[w.status]}
                  taken={w.status === "found" || w.status === "tried-nothing"}
                  time={durationText(w.ms)}
                  note={
                    w.status === "found" || w.status === "tried-nothing"
                      ? versesText(
                          w.reopened.length ? w.reopened : w.handedOver
                        )
                      : w.reason
                  }
                >
                  <WayDetail way={w} trace={trace} />
                </Node>
              ))}
            </ol>
          ) : s.id === "dedicated" && trace.groupResearch?.table?.length ? (
            <GroupTable group={trace.groupResearch} />
          ) : null;
        return (
          <Node
            key={s.id}
            id={"sb-diag-" + s.id + "-" + trace.totalMs}
            label={stageLabel(t, s.id)}
            actor={s.actor}
            status={stageStatus(t, s.status)}
            icon={stageIcon[s.status]}
            taken={taken}
            time={durationText(s.ms)}
            note={
              s.id === "passage-finder" && finder.ran
                ? t("ask-diag-reads-used", {
                    used: finder.used,
                    cap: finder.cap,
                  })
                : taken &&
                    s.id !== "dedicated" &&
                    s.id !== "unattributed" &&
                    s.id !== "outcome"
                  ? undefined
                  : s.reason
            }
            sub={ways}
          >
            <StageDetail stage={s} trace={trace} />
          </Node>
        );
      })}
    </ol>
  );
}

/** "How this was answered": collapsed by default, one click opens it. */
export function AskDiagnostics({ trace }: { trace: unknown }) {
  const { t } = useI18n();
  const [copy, setCopy] = useState<"idle" | "copied" | "failed">("idle");
  const [expanded, setExpanded] = useState(false);
  async function copyJson() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(trace, null, 2));
      setCopy("copied");
    } catch {
      setCopy("failed");
    }
  }
  const valid = isRunDiagnostics(trace);
  const text = valid ? describeRun(trace, t) : null;
  return (
    <details
      className="sb-ask-diag"
      onToggle={(e) => {
        if (e.target === e.currentTarget) setExpanded(e.currentTarget.open);
      }}
    >
      <summary>{t("ask-diag-title")}</summary>
      {!valid && <p>{t("ask-diag-unsupported")}</p>}
      {valid && text && (
        <>
          <p className="sb-diag-muted">
            {t("ask-diag-intro")}{" "}
            {t("ask-diag-total", { time: durationText(trace.totalMs) })}
          </p>
          {text.route.map((s) => (
            <p key={s}>{s}</p>
          ))}
          <div className="sb-diag-summary">
            <section>
              <h4>{t("ask-diag-what-worked")}</h4>
              <ul>
                {text.worked.length ? (
                  text.worked.map((s) => <li key={s}>{s}</li>)
                ) : (
                  <li>{t("ask-diag-nothing")}</li>
                )}
              </ul>
            </section>
            <section>
              <h4>{t("ask-diag-what-not")}</h4>
              <ul>
                {text.didNot.length ? (
                  text.didNot.map((s) => <li key={s}>{s}</li>)
                ) : (
                  <li>{t("ask-diag-nothing")}</li>
                )}
              </ul>
            </section>
          </div>
          {!!trace.claims.optionChecks?.length && (
            <section>
              <h4>{t("ask-diag-options")}</h4>
              {trace.claims.optionChecks.map((option) => (
                <details key={option.option}>
                  <summary>
                    {option.option} · {option.outcome}
                  </summary>
                  <Facts
                    rows={[
                      [t("ask-diag-option-source"), list(option.from)],
                      [
                        t("ask-diag-option-seeds"),
                        versesText(option.graph.seeds),
                      ],
                      [
                        t("ask-diag-option-forward"),
                        versesText([
                          ...new Set(
                            option.graph.forward.map((row) => row.verse)
                          ),
                        ]),
                      ],
                      [t("ask-diag-option-backward"), option.graph.status],
                      [
                        t("ask-diag-option-words"),
                        list(
                          option.graph.verified.map(
                            (row) => row.token + " · " + row.standing
                          )
                        ),
                      ],
                      [t("ask-diag-option-read"), versesText(option.read)],
                      [t("ask-diag-option-claims"), list(option.claims)],
                    ]}
                  />
                </details>
              ))}
            </section>
          )}
          {expanded && <AskRunProvenance trace={trace} />}
          <RunFlow trace={trace} />
        </>
      )}
      <button
        type="button"
        className="sb-ask-revise"
        onClick={() => void copyJson()}
      >
        {t("ask-diag-copy")}
      </button>
      <span role="status">
        {copy === "copied"
          ? t("ask-diag-copied")
          : copy === "failed"
            ? t("ask-diag-copy-failed")
            : ""}
      </span>
      {copy === "failed" && (
        <pre className="sb-diag-json">{JSON.stringify(trace, null, 2)}</pre>
      )}
    </details>
  );
}
