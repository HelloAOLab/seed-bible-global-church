import { useState } from "preact/hooks";
import type { ComponentChildren } from "preact";
import { useI18n } from "../../i18n";
import { durationText, type RunDiagnostics } from "./askDiagnostics";

/** Defer formatting large source receipts until the reader actually inspects them. */
function RecordDetail({ label, value }: { label: string; value: unknown }) {
  const [opened, setOpened] = useState(false);
  if (value == null) return null;
  return (
    <details
      className="sb-diag-raw"
      onToggle={(e) => setOpened(e.currentTarget.open)}
    >
      <summary>{label}</summary>
      {opened && <pre>{JSON.stringify(value, null, 2)}</pre>}
    </details>
  );
}

export function AskRunProvenance({ trace }: { trace: RunDiagnostics }) {
  const { t } = useI18n();
  const { execution, receipt } = trace;
  const sceneRows = (receipt?.searches ?? []).flatMap(
    (s) => s.occurrences ?? []
  );
  const activeSettings = new Map<string, (typeof sceneRows)[number]>();
  for (const row of sceneRows) {
    const proven = row.proof?.rule === "rule_nt_scene_place";
    if (row.scenePlaceInference !== "active" && !proven) continue;
    const place = row.place ?? row.proof?.conclusion[2];
    if (!place) continue;
    const key = JSON.stringify([row.verse, row.scene, place]);
    if (proven || !activeSettings.has(key)) activeSettings.set(key, row);
  }

  const events: {
    at: number;
    seq: number;
    label: string;
    summary?: string;
    detail: unknown;
    exchange?: ComponentChildren;
  }[] = [];
  const stages = new Map(trace.stages.map((s) => [s.id, s]));
  const playbook = stages.get("playbook");
  if (playbook && playbook.startMs != null)
    events.push({
      at: playbook.startMs,
      seq: -1,
      label: t("ask-diag-stage-playbook"),
      summary: playbook.reason,
      detail: playbook.detail,
    });
  for (const mark of execution?.marks ?? []) {
    const d = mark.detail;
    const subject = d?.name ?? d?.step ?? d?.way ?? d?.path ?? d?.flow;
    const text =
      d?.reason ??
      d?.note ??
      d?.koine ??
      d?.error ??
      (mark.stage === "route" ? stages.get("plan-choice")?.reason : undefined);
    const stepName =
      mark.stage === "step"
        ? trace.steps?.find((s) => s.step === subject)?.text
        : undefined;
    events.push({
      at: mark.at,
      seq: mark.seq,
      label: [
        stepName ?? mark.stage,
        stepName ? undefined : subject,
        mark.phase,
      ]
        .filter(Boolean)
        .join(" · "),
      summary: [d?.status, text].filter(Boolean).join(" · "),
      detail: d,
    });
  }
  // Earlier traces still have timed reads and model calls, without raw host marks.
  if (!execution)
    for (const [i, step] of (trace.steps ?? []).entries()) {
      events.push({ at: step.startMs, seq: i, label: step.text, detail: step });
    }
  for (const call of trace.modelCalls ?? []) {
    const uses = call.toolUses?.map((u) => u.name);
    events.push({
      at: call.startMs,
      seq: call.seq,
      label: t("ask-prov-model-call", { name: call.name }),
      summary: [
        call.model,
        durationText(call.ms),
        uses?.length && uses.join(", "),
        call.codeCheck,
        call.problem,
        call.error,
      ]
        .filter(Boolean)
        .join(" · "),
      detail: call,
      exchange: (
        <>
          {!!call.resultIds?.length && (
            <div>
              {t("ask-prov-result-ids")} · {call.resultIds.join(", ")}
            </div>
          )}
          {!!call.offeredTools?.length && (
            <div>
              {t("ask-prov-menu")} · {call.offeredTools.join(", ")}
            </div>
          )}
          {call.toolUses?.map((u, i) => (
            <RecordDetail
              key={i}
              label={t("ask-prov-arguments", { name: u.name })}
              value={u.input}
            />
          ))}
        </>
      ),
    });
  }
  for (const call of trace.memory.calls) {
    if (typeof call.startMs === "number")
      events.push({
        at: call.startMs,
        seq: call.seq,
        label: "MeMo · " + call.outcome,
        summary: [call.reply, durationText(call.ms)]
          .filter(Boolean)
          .join(" · "),
        detail: call,
      });
  }
  events.push({
    at: trace.totalMs,
    seq: Number.MAX_SAFE_INTEGER,
    label: t("ask-diag-stage-outcome"),
    summary:
      trace.outcome.explanation ?? trace.outcome.status ?? trace.outcome.kind,
    detail: trace.outcome,
  });
  events.sort((a, b) => a.at - b.at || a.seq - b.seq);
  const research = receipt?.research;
  const modelTurns = trace.modelCalls?.length ?? 0;
  const opened = Object.entries(receipt?.spentBySource ?? {});
  const show = (label: string, content: ComponentChildren) => (
    <div>
      <dt>{label}</dt>
      <dd>{content}</dd>
    </div>
  );
  return (
    <section className="sb-run-provenance">
      <h4>{t("ask-prov-title")}</h4>
      <dl className="sb-diag-facts">
        {trace.runRef && show(t("ask-prov-id"), <code>{trace.runRef}</code>)}
        {show(t("ask-prov-mode"), trace.orchestration)}
        {receipt?.contract?.name &&
          show(t("ask-prov-contract"), receipt.contract.name)}
        {show(t("ask-diag-model-calls"), String(modelTurns))}
        {research && show(t("ask-prov-stop"), research.stop)}
        {opened.length > 0 &&
          show(
            t("ask-prov-attempted"),
            opened.map(([source, refs]) => (
              <div key={source}>
                {source} · {refs.length}
              </div>
            ))
          )}
        {trace.passageFinder.ran &&
          show(
            t("ask-prov-handoffs"),
            t("ask-diag-reads-used", {
              used: trace.passageFinder.used,
              cap: trace.passageFinder.cap,
            })
          )}
        {receipt?.openObligations?.map((o, i) => (
          <div key={i}>
            <dt>{o.state}</dt>
            <dd>{o.requirement}</dd>
          </div>
        ))}
        {receipt?.errors?.map((error, i) => (
          <div key={i}>
            <dt>{t("ask-prov-source-error")}</dt>
            <dd>{error}</dd>
          </div>
        ))}
      </dl>
      {activeSettings.size > 0 && (
        <section>
          <h4>{t("ask-prov-scene-places")}</h4>
          {Array.from(activeSettings, ([key, row]) => {
            const proof = row.proof;
            const place = (row.place ?? proof?.conclusion[2])
              ?.split("#place-")
              .pop()
              ?.replace(/_[1-3]?[A-Za-z]+\.\d+.*$/, "")
              .replaceAll("_", " ");
            return (
              <details key={key}>
                <summary>
                  {row.verse} → {place} · {t("ask-prov-scene-active")}
                </summary>
                <p>
                  {t("ask-prov-scene-source-review", { status: row.status })}
                </p>
                {proof ? (
                  <>
                    <p>
                      {t("ask-prov-scene-rule", {
                        rule: proof.rule,
                        count: proof.premises.length,
                      })}
                    </p>
                    <ul>
                      {proof.premises.map((p) => (
                        <li key={p.p}>
                          {p.s.split("#").pop()} →{" "}
                          <strong>{p.p.split("#").pop()}</strong> →{" "}
                          {p.o.split("#").pop()}
                          <small> ({p.graph})</small>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p>{t("ask-prov-scene-without-proof")}</p>
                )}
              </details>
            );
          })}
        </section>
      )}
      {!!receipt?.searches?.length && (
        <details>
          <summary>
            {t("ask-prov-searches", { count: receipt.searches.length })}
          </summary>
          <ol className="sb-prov-list">
            {receipt.searches.map((row, i) => (
              <li key={i}>
                <strong>{row.source}</strong>
                {typeof row.eligible === "number" &&
                  " · " + t("ask-prov-eligible", { count: row.eligible })}
                {typeof row.retained === "number" &&
                  " · " + t("ask-prov-retained", { count: row.retained })}
                <RecordDetail label={t("ask-prov-inspect")} value={row} />
              </li>
            ))}
          </ol>
        </details>
      )}
      {opened.length > 0 && (
        <details>
          <summary>{t("ask-prov-addresses")}</summary>
          {opened.map(([name, refs]) => (
            <p key={name}>
              <strong>{name}</strong> · {refs.join(", ")}
            </p>
          ))}
        </details>
      )}
      {!research && (
        <p className="sb-diag-muted">{t("ask-prov-no-research")}</p>
      )}
      {!!research?.calls?.length && (
        <>
          <h5>{t("ask-prov-research")}</h5>
          <ol className="sb-prov-list">
            {research.calls.map((call, i) => (
              <li key={call.id + i}>
                <strong>
                  {t("ask-prov-turn", { turn: call.turn })} ·{" "}
                  <code>{call.name}</code>
                </strong>
                <div>
                  {call.status}
                  {call.note && " · " + call.note}
                </div>
                <RecordDetail label={t("ask-prov-input-result")} value={call} />
              </li>
            ))}
          </ol>
        </>
      )}
      <h5>{t("ask-prov-timeline")}</h5>
      <p className="sb-diag-muted">{t("ask-prov-time-note")}</p>
      <ol className="sb-prov-list">
        {events.map((e, i) => (
          <li key={i}>
            <span className="sb-prov-time">+{durationText(e.at)}</span>{" "}
            <strong>{e.label}</strong>
            {e.summary && <div>{e.summary}</div>}
            {e.exchange}
            <RecordDetail label={t("ask-prov-inspect")} value={e.detail} />
          </li>
        ))}
      </ol>
      <RecordDetail label={t("ask-prov-skills")} value={execution?.skills} />
      <RecordDetail
        label={t("ask-prov-attempts")}
        value={execution?.attempts}
      />
      <RecordDetail label={t("ask-prov-receipt")} value={receipt} />
      <RecordDetail
        label={t("ask-prov-evidence")}
        value={execution?.evidence}
      />
      <RecordDetail label={t("ask-prov-outcome")} value={trace.outcome} />
      {trace.notes?.map((note, i) => (
        <p key={i} className="sb-diag-muted">
          {note}
        </p>
      ))}
    </section>
  );
}
