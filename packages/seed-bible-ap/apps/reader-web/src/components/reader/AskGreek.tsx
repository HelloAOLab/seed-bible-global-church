import { useI18n } from "../../i18n";
import type { AskTurn, VerseEvent } from "./scripture-ask-stream";

function Verse({ row }: { row: VerseEvent }) {
  const { t } = useI18n();
  return (
    <div className="sb-ask-verse">
      <div className="sb-ask-source">
        <strong>{row.label}</strong>
        <span>
          {row.stage === "scan" ? t("ask-scanned") : t("ask-read-verse")}
        </span>
      </div>
      <p lang="grc" dir="ltr">
        {row.greek}
      </p>
    </div>
  );
}

export function GreekEvidence({
  turn,
  active,
}: {
  turn: AskTurn;
  active: boolean;
}) {
  const { t } = useI18n();
  const rows = turn.readings ?? [];
  const latest = rows.at(-1);
  const showCurrent = active && !turn.answer && latest;
  const history = showCurrent ? rows.slice(0, -1) : rows;
  return (
    <>
      {turn.greekQuestion && (
        <div className="sb-ask-koine">
          <h4>{t("ask-greek-question")}</h4>
          <p lang="grc" dir="ltr">
            {turn.greekQuestion}
          </p>
        </div>
      )}
      {latest && (
        <section
          className="sb-ask-passages"
          aria-label={t("ask-source-heading")}
        >
          {showCurrent && (
            <div aria-live="polite" aria-atomic="true">
              <Verse row={latest} />
            </div>
          )}
          {history.length > 0 && (
            <details>
              <summary>
                {showCurrent
                  ? t("ask-previous-verses", { count: history.length })
                  : t("ask-reviewed-verses", { count: history.length })}
              </summary>
              <div className="sb-ask-earlier">
                {history.map((row) => (
                  <Verse key={row.verse} row={row} />
                ))}
              </div>
            </details>
          )}
          <small>
            {t("ask-edition")}
            {turn.limited && " " + t("ask-sample")}
          </small>
        </section>
      )}
    </>
  );
}
