import type { BibleEnv } from "./bible";

/** Only the reader's question and recent user turns travel to the public writings harness. */
export async function streamScriptureAsk(
  env: BibleEnv,
  input: unknown,
  signal?: AbortSignal
) {
  const body = input as {
    question?: unknown;
    history?: unknown;
    locale?: unknown;
  } | null;
  const question =
    typeof body?.question === "string" ? body.question.trim() : "";
  if (!question || question.length > 2000)
    return Response.json(
      { error: "Enter a question of up to 2,000 characters." },
      { status: 400 }
    );
  const history = Array.isArray(body?.history)
    ? body.history
        .slice(-4)
        .filter(
          (text): text is string => typeof text === "string" && !!text.trim()
        )
        .map((text) => ({ role: "user", text: text.slice(0, 2000) }))
    : [];
  const locale =
    typeof body?.locale === "string" && body.locale.startsWith("es")
      ? "es"
      : "en";
  const endpoint = new URL(
    "/ask",
    env.SCRIPTURE_A2A_URL ?? "https://scripture.faithnet.io"
  );
  const init = {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/x-ndjson",
    },
    body: JSON.stringify({
      question,
      mode: "writings",
      context: { history, answerLocale: locale },
    }),
    signal,
  };
  const upstream = env.SCRIPTURE
    ? await env.SCRIPTURE.fetch(endpoint, init)
    : await fetch(endpoint, init);
  if (
    !upstream.ok ||
    !upstream.body ||
    !upstream.headers.get("content-type")?.includes("application/x-ndjson")
  )
    return Response.json(
      { error: "The Scripture service could not open the question." },
      { status: 502 }
    );
  return new Response(upstream.body, {
    headers: {
      "content-type": "application/x-ndjson",
      "cache-control": "no-store",
    },
  });
}
