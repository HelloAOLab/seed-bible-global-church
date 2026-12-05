import { SignJWT, jwtVerify } from "jose";
import type { Reader } from "../session";
import type { BibleEnv } from "./bible";

// The workspace authenticates the reader on every turn. A signed transcript excerpt
// lets it relay its own prior replies without writing conversations into an agent vault.
type ChatEnv = BibleEnv & { A2A_INTERNAL_MARKER?: string };
type Reply = {
  question: string;
  answer: string;
  passages: string[];
  followUps: string[];
  applicationFocus?: {
    wording: string;
    prompt: string;
    options: { reply: string; term: string }[];
  };
  researchFocus?: {
    person: string;
    subject: string;
    predicate: "hasPartner" | "hasParent" | "hasSibling" | "hasChild";
  };
};
const encoder = new TextEncoder();
const purpose = "seed-reader.scripture-conversation.v1";
async function receiptKey(marker: string) {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(marker),
    "HKDF",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode(purpose),
      info: encoder.encode("turn receipt"),
    },
    material,
    256
  );
  return new Uint8Array(bits);
}
function strings(value: unknown, limit: number, size: number): string[] {
  return Array.isArray(value)
    ? value
        .filter((v): v is string => typeof v === "string" && v.length <= size)
        .slice(0, limit)
    : [];
}
export async function streamScriptureAsk(
  env: ChatEnv,
  input: unknown,
  signal?: AbortSignal,
  reader?: Reader
) {
  const body = input as {
    question?: unknown;
    history?: unknown;
    locale?: unknown;
    receipts?: unknown;
    orchestration?: unknown;
    diagnostics?: unknown;
  } | null;
  const question =
    typeof body?.question === "string" ? body.question.trim() : "";
  if (!question || question.length > 2000)
    return Response.json(
      { error: "Enter a question of up to 2,000 characters." },
      { status: 400 }
    );
  const history: {
    role: string;
    text: string;
    passages?: string[];
    followUps?: string[];
    researchFocus?: Reply["researchFocus"];
    applicationFocus?: Reply["applicationFocus"];
  }[] = Array.isArray(body?.history)
    ? body.history
        .slice(-4)
        .filter(
          (text): text is string => typeof text === "string" && !!text.trim()
        )
        .map((text) => ({ role: "user", text: text.slice(0, 2000) }))
    : [];
  const audience = reader
    ? reader.estate + "/" + reader.agent.toLowerCase()
    : undefined;
  const key =
    audience && env.A2A_INTERNAL_MARKER
      ? await receiptKey(env.A2A_INTERNAL_MARKER)
      : undefined;
  const receipts = strings(body?.receipts, 4, 28000);
  if (receipts.length && audience && key) {
    history.length = 0;
    for (const ticket of receipts) {
      try {
        const { payload } = await jwtVerify(ticket, key, {
          algorithms: ["HS256"],
          issuer: purpose,
          audience,
        });
        const turn = payload.turn as Reply;
        history.push(
          { role: "user", text: turn.question },
          {
            role: "agent",
            text: turn.answer,
            passages: turn.passages,
            followUps: turn.followUps,
            researchFocus: turn.researchFocus,
            applicationFocus: turn.applicationFocus,
          }
        );
      } catch {
        /* Expired receipts or another reader's exchange supply no context. */
      }
    }
  }
  const locale =
    typeof body?.locale === "string" && body.locale.startsWith("es")
      ? "es"
      : "en";
  // The reader may ask for the Scripture service's newer orchestration and for the run's diagnostic trace. Only the
  // service's own setting names pass; anything else leaves the request exactly as before.
  const orchestration =
    body?.orchestration === "plan" || body?.orchestration === "plan+tools"
      ? body.orchestration
      : undefined;
  const diagnostics = body?.diagnostics === true;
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
      context: {
        history,
        answerLocale: locale,
        ...(orchestration ? { orchestration } : {}),
      },
      ...(diagnostics ? { diagnostics: true } : {}),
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
  let stream = upstream.body;
  if (key && audience) {
    const decoder = new TextDecoder();
    let pending = "";
    async function line(
      raw: string,
      c: TransformStreamDefaultController<Uint8Array>
    ) {
      if (!raw.trim()) return;
      const e = JSON.parse(raw);
      if (
        e.event === "answer" &&
        (e.ok || e.reason) &&
        typeof e.answer === "string"
      ) {
        const turn: Reply = {
          question,
          answer: e.answer.slice(0, 2000),
          passages: strings(e.conversationPassages ?? e.passages, 12, 45),
          followUps: strings(e.followUps, 4, 320),
          ...(e.applicationFocus &&
          typeof e.applicationFocus.wording === "string" &&
          typeof e.applicationFocus.prompt === "string" &&
          Array.isArray(e.applicationFocus.options) &&
          e.applicationFocus.options.length === 2 &&
          e.applicationFocus.options.every(
            (o: { reply?: unknown; term?: unknown } | null) =>
              o && typeof o.reply === "string" && typeof o.term === "string"
          )
            ? {
                applicationFocus: {
                  wording: e.applicationFocus.wording.slice(0, 180),
                  prompt: e.applicationFocus.prompt.slice(0, 240),
                  options: e.applicationFocus.options.map(
                    (o: { reply: string; term: string }) => ({
                      reply: o.reply.slice(0, 180),
                      term: o.term.slice(0, 48),
                    })
                  ),
                },
              }
            : {}),
          ...(["hasPartner", "hasParent", "hasSibling", "hasChild"].includes(
            e.researchFocus?.predicate
          ) &&
          typeof e.researchFocus.person === "string" &&
          typeof e.researchFocus.subject === "string"
            ? {
                researchFocus: {
                  predicate: e.researchFocus.predicate,
                  person: e.researchFocus.person.slice(0, 80),
                  subject: e.researchFocus.subject.slice(0, 250),
                },
              }
            : {}),
        };
        e.continuation = await new SignJWT({ turn })
          .setProtectedHeader({ alg: "HS256" })
          .setIssuer(purpose)
          .setAudience(audience!)
          .setIssuedAt()
          .setExpirationTime("8h")
          .sign(key!);
      }
      c.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
    }
    stream = stream.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        async transform(chunk, c) {
          pending += decoder.decode(chunk, { stream: true });
          const lines = pending.split("\n");
          pending = lines.pop()!;
          for (const text of lines) await line(text, c);
        },
        async flush(c) {
          await line(pending + decoder.decode(), c);
        },
      })
    );
  }
  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson",
      "cache-control": "no-store",
    },
  });
}
