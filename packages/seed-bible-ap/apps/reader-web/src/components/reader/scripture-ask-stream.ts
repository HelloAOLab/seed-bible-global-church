export type Intent = {
  relatedPeople?: {
    subject: string;
    label: string;
    work: string;
    question: string;
  }[];
  conversationSubject?: string;
  aspects: string[];
  situationRequest?: {
    kind: "condition" | "event-location" | "person-history";
    wording: string;
    predicate: string;
    targetClass: string;
  };
  recordLookup?: {
    kind: "personal-relation" | "group-members";
    wording: string;
    predicate?: string;
  };
  requestedRole?: { notation: string; label: string; wording: string };
  mentions: { kind: string; text: string }[];
  references: string[];
  scope: string;
  requires: string[];
  ontologyClasses: string[];
};
export type WritingExample = {
  locator: string;
  period: string;
  attribution: string;
  licence: string;
  quote: string;
  url: string | null;
  matched: string[];
};
export type VerseEvent = {
  event: "verse";
  verse: string;
  label: string;
  greek: string;
  edition: string;
  stage: "read" | "scan";
};
export type AnswerEvent = {
  event: "answer";
  orchestration?: unknown;
  runRef?: string;
  ok: boolean;
  answer: string;
  greekAnswer?: string;
  reason?: string;
  openAspects?: string[];
  status?: string;
  passages?: string[];
  followUps?: string[];
  continuation?: string;
  comparisons?: WritingExample[];
  /** The run's diagnostic trace, present when the request asked for it (askDiagnostics.ts). */
  diagnostics?: unknown;
};
/** The verified answer as soon as every check has passed, before the service records and signs the run. The final
 *  `answer` event follows with the passages, receipt and diagnostics; older services never send this one. */
export type AnswerReadyEvent = {
  event: "answer-ready";
  ok: boolean;
  answer: string;
  greekAnswer?: string;
  status?: string;
  passages?: string[];
};
export type AskEvent =
  | { event: "intent"; intent: Intent }
  | { event: "greek-question"; question: string }
  | { event: "greek-rendering" }
  | VerseEvent
  | { event: "verse-limit"; stage: VerseEvent["stage"]; limit: number }
  | AnswerReadyEvent
  | AnswerEvent;

/** What one turn of the Ask pane shows; `readyAt`/`startedAt` drive the progress line. */
export type AskTurn = {
  question: string;
  greekQuestion?: string;
  readings?: VerseEvent[];
  limited?: boolean;
  rendering?: boolean;
  greekAnswer?: string;
  startedAt?: number;
  readyAt?: number;
  intent?: Intent;
  answer?: string;
  reason?: string;
  openAspects?: string[];
  status?: string;
  passages?: string[];
  error?: string;
  continuation?: string;
  followUps?: string[];
  comparisons?: WritingExample[];
  diagnostics?: unknown;
};

/** The change one stream event makes to its turn. The early text stays in place (same string, no re-render of new
 *  text); the final event always wins: it replaces differing text, and a failed final removes the early text. */
export function askEventPatch(
  event: AskEvent,
  now = Date.now(),
  previous?: AskTurn
): Partial<AskTurn> {
  if (event.event === "greek-question")
    return { greekQuestion: event.question };
  if (event.event === "greek-rendering") return { rendering: true };
  if (event.event === "verse-limit") return { limited: true };
  if (event.event === "verse") {
    const seen = previous?.readings ?? [];
    const prior = seen.find((v) => v.verse === event.verse);
    if (prior && (prior.stage === "read" || event.stage === "scan")) return {};
    return { readings: [...seen.filter((v) => v !== prior), event] };
  }
  if (event.event === "intent") return { intent: event.intent };
  if (event.event === "answer-ready")
    return event.ok && typeof event.answer === "string" && event.answer.trim()
      ? { answer: event.answer, greekAnswer: event.greekAnswer, readyAt: now }
      : {};
  // The service sends the signed run reference and the planning/research receipt beside the diagnostic trace.
  // Only these provenance fields belong in the inspectable record. The continuation is a credential.
  const diagnostics =
    event.diagnostics &&
    typeof event.diagnostics === "object" &&
    (event.runRef || event.orchestration)
      ? {
          ...event.diagnostics,
          ...(event.runRef ? { runRef: event.runRef } : {}),
          ...(event.orchestration ? { receipt: event.orchestration } : {}),
        }
      : event.diagnostics;
  if (event.ok || event.reason)
    return {
      answer: event.answer,
      greekAnswer: event.ok ? event.greekAnswer : undefined,
      reason: event.reason,
      openAspects: event.openAspects,
      status: event.status,
      passages: event.passages,
      continuation: event.continuation,
      followUps: event.followUps,
      comparisons: event.comparisons,
      diagnostics,
    };
  return {
    answer: undefined,
    greekAnswer: undefined,
    error: event.answer,
    diagnostics,
  };
}

/** Which stage of the run the waiting reader is told about. */
export function askPhase(
  turn: AskTurn
): "interpreting" | "reading" | "finishing" {
  return turn.answer ? "finishing" : turn.intent ? "reading" : "interpreting";
}

/** Fetch may split a line or a Greek character at any byte. */
export async function readAskStream(
  body: ReadableStream<Uint8Array>,
  receive: (event: AskEvent) => void
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let answered = false;
  function consume(line: string) {
    if (!line.trim()) return;
    const value = JSON.parse(line) as { event?: unknown };
    if (answered) throw Error("Unexpected Scripture response.");
    // Events this reader does not know (a newer service's stage events) are skipped, not fatal.
    if (
      value.event !== "greek-question" &&
      value.event !== "verse" &&
      value.event !== "verse-limit" &&
      value.event !== "greek-rendering" &&
      value.event !== "intent" &&
      value.event !== "answer-ready" &&
      value.event !== "answer"
    )
      return;
    if (value.event === "answer") answered = true;
    receive(value as AskEvent);
  }
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop()!;
      lines.forEach(consume);
    }
    consume(pending + decoder.decode());
    if (!answered)
      throw Error(
        "The connection ended before the Scripture service finished."
      );
  } finally {
    reader.releaseLock();
  }
}
