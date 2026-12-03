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
type Event =
  | { event: "intent"; intent: Intent }
  | {
      event: "answer";
      ok: boolean;
      answer: string;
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

/** Fetch may split a line or a Greek character at any byte. */
export async function readAskStream(
  body: ReadableStream<Uint8Array>,
  receive: (event: Event) => void
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let answered = false;
  function consume(line: string) {
    if (!line.trim()) return;
    const value = JSON.parse(line) as Event;
    if (answered || (value.event !== "intent" && value.event !== "answer"))
      throw Error("Unexpected Scripture response.");
    if (value.event === "answer") answered = true;
    receive(value);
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
