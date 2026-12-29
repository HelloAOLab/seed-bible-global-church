// THE SCRIPTURE AGENT'S MEMBERS' SERVICE, in the account pane of a person whose Home it takes credentials from: ask,
// approve at your Home, then compare the open passage across editions. Every ending is said, including "no".
import { useI18n } from "../../i18n";
import type { ReaderState } from "../../state";
import { estateById } from "../../../../../estate/faithnet";

export function ScriptureMembersCard({ state }: { state: ReaderState }) {
  const { t } = useI18n();
  const estate = estateById(state.session.value?.estate);
  if (!estate?.memberAccess) return null;
  const m = state.scriptureMembers;
  const at = m.state.value;
  const busy = at === "asking" || at === "waiting";
  const { reading } = state;
  const verse = state.selection.verses.value[0] ?? 1;
  const reference = `${reading.chapterRef.value}.${verse}`;
  const compared = m.comparison.value;
  return (
    <div className="sb-account-card sb-members-card">
      <p className="sb-small">
        <strong>
          {t("members-title", {
            defaultValue: "Compare editions with the Scripture agent",
          })}
        </strong>
      </p>
      <p className="sb-small sb-muted">
        {t("members-blurb", {
          home: estate.label,
          defaultValue:
            "For members of {{home}} with a registered name. The Scripture agent asks your own agent to show those two credentials; you approve or decline at your Home. This reader never sees them.",
        })}
      </p>
      <div role="status" aria-live="polite" className="sb-small">
        {at === "asking" &&
          t("members-asking", { defaultValue: "Asking your agent…" })}
        {at === "waiting" && (
          <>
            {t("members-waiting", {
              defaultValue:
                "Your agent has the question. Open your Home to approve or decline it.",
            })}{" "}
            <a href={`${estate.home}/`} target="_blank" rel="noreferrer">
              {t("open-home", { defaultValue: "Open your Home" })}
            </a>
          </>
        )}
        {at === "open" &&
          t("members-open", {
            time: m.until.value
              ? new Date(m.until.value).toLocaleTimeString([], {
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : "",
            defaultValue: "Open to you until {{time}}.",
          })}
        {at === "declined" &&
          t("members-declined", {
            defaultValue:
              "Not shown: the request was declined, or your Home does not hold both credentials.",
          })}
        {at === "refused" &&
          t("members-refused", {
            defaultValue:
              "The Scripture agent did not accept what it was shown, so this stays closed.",
          })}
        {at === "ended" &&
          t("members-ended", {
            defaultValue: "That request has ended. Ask again to use this.",
          })}
        {at === "failed" &&
          (m.error.value ||
            t("members-failed", {
              defaultValue: "The request could not be made. Please try again.",
            }))}
      </div>
      {at === "open" && (
        <>
          {m.error.value !== null && (
            <p className="sb-small sb-pane-error">
              {m.error.value ||
                t("members-not-read", {
                  defaultValue: "That passage could not be read.",
                })}
            </p>
          )}
          {compared && (
            <dl className="sb-small">
              {compared.readings.map((r) => (
                <div key={r.edition}>
                  <dt>
                    <strong>{r.edition.toUpperCase()}</strong>{" "}
                    <span className="sb-muted">{compared.reference}</span>
                  </dt>
                  <dd>{r.text ?? r.error}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}
      <div className="sb-note-card-actions">
        {at === "open" ? (
          <button
            type="button"
            className="sb-note-button sb-note-button-primary"
            disabled={m.comparing.value}
            onClick={() => void m.compare(reference)}
          >
            {t("members-compare", {
              reference: `${reading.bookName.value} ${reading.chapterNumber.value}:${verse}`,
              defaultValue: "Compare {{reference}}",
            })}
          </button>
        ) : (
          <button
            type="button"
            className="sb-note-button sb-note-button-primary"
            disabled={busy}
            onClick={() => void m.ask()}
          >
            {t("members-ask", { defaultValue: "Ask my agent" })}
          </button>
        )}
      </div>
    </div>
  );
}
