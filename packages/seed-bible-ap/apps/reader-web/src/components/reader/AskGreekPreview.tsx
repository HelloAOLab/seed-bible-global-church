import { useEffect, useRef, useState } from "preact/hooks";
import { A2A_BASE } from "../../api";
import { useI18n } from "../../i18n";

// One outstanding translation and at most one queued transcript. Continually
// changing interim results must neither starve the first preview nor flood Ask.
export function AskGreekPreview({
  text,
  token,
  listening,
}: {
  text: string;
  token: string;
  listening: boolean;
}) {
  const { t } = useI18n();
  const [result, setResult] = useState<{ source: string; greek?: string }>();
  const wake = useRef<() => void>(() => {});
  const latest = useRef(text);
  latest.current = text;
  const paragraph = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    let closed = false;
    let sent = "";
    let current: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let next = 0;
    async function translate() {
      timer = undefined;
      const source = latest.current;
      if (!source || source === sent) return;
      sent = source;
      next = Date.now() + 2200;
      const controller = new AbortController();
      current = controller;
      const timeout = setTimeout(() => controller.abort(), 10500);
      let greek: string | undefined;
      try {
        const res = await fetch(A2A_BASE + "/scripture/ask/preview", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: "Bearer " + token,
          },
          body: JSON.stringify({ question: source }),
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as { greek?: unknown };
          if (typeof data.greek === "string" && data.greek.trim())
            greek = data.greek;
        }
      } catch {
        /* Editing and Ask stay available when the translation is unavailable. */
      } finally {
        clearTimeout(timeout);
        current = undefined;
        if (!closed) {
          if (latest.current.startsWith(source)) setResult({ source, greek });
          schedule();
        }
      }
    }
    function schedule() {
      if (
        closed ||
        current ||
        timer !== undefined ||
        !latest.current ||
        latest.current === sent
      )
        return;
      timer = setTimeout(
        translate,
        sent ? Math.max(100, next - Date.now()) : 450
      );
    }
    wake.current = schedule;
    schedule();
    return () => {
      closed = true;
      clearTimeout(timer);
      current?.abort();
    };
  }, [token]);
  useEffect(() => wake.current(), [text]);
  const greek =
    result && text.startsWith(result.source) ? result.greek : undefined;
  useEffect(() => {
    if (listening && paragraph.current)
      paragraph.current.scrollTop = paragraph.current.scrollHeight;
  }, [greek, listening]);
  return (
    <div className="sb-ask-koine sb-ask-preview">
      <h4>{t("ask-greek-preview")}</h4>
      {greek && (
        <p ref={paragraph} dir="ltr" lang="grc">
          {greek}
        </p>
      )}
      {result?.source !== text ? (
        <small>{t("ask-preview-working")}</small>
      ) : (
        !greek && <small>{t("ask-preview-unavailable")}</small>
      )}
    </div>
  );
}
