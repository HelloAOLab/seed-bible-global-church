import { useEffect, useRef, useState } from "preact/hooks";

// Both constructors implement the same browser API. Some TypeScript DOM libraries omit it.
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: (event: {
    results: ArrayLike<{ 0: { transcript: string } }>;
  }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
}
type RecognitionConstructor = new () => Recognition;

export function useAskMicrophone(
  locale: string,
  setText: (value: string) => void
) {
  const api = globalThis as typeof globalThis & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  const Recognizer = api.SpeechRecognition ?? api.webkitSpeechRecognition;
  const session = useRef<{ engine: Recognition; original: string } | null>(
    null
  );
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<
    "permission" | "empty" | "failed" | null
  >(null);

  function abort() {
    const active = session.current;
    session.current = null;
    active?.engine.abort();
  }
  useEffect(() => () => abort(), []);

  function cancel() {
    if (session.current) setText(session.current.original);
    abort();
    setListening(false);
    setProblem(null);
  }

  function start(original: string) {
    if (!Recognizer || session.current) return;
    setProblem(null);
    try {
      const engine = new Recognizer();
      session.current = { engine, original };
      engine.lang = locale.startsWith("en") ? "en-US" : locale;
      engine.continuous = false;
      engine.interimResults = true;
      let heard = false;
      const current = () => session.current?.engine === engine;
      engine.onresult = ({ results }) => {
        if (!current()) return;
        const text = Array.from(results, (r) => r[0].transcript.trim())
          .filter(Boolean)
          .join(" ");
        heard = !!text;
        setText(
          [original.trimEnd(), text].filter(Boolean).join(" ").slice(0, 2000)
        );
      };
      engine.onerror = ({ error }) => {
        if (!current()) return;
        session.current = null;
        setListening(false);
        setProblem(
          ["not-allowed", "service-not-allowed"].includes(error)
            ? "permission"
            : error === "no-speech"
              ? "empty"
              : "failed"
        );
      };
      engine.onend = () => {
        if (!current()) return;
        session.current = null;
        setListening(false);
        if (!heard) setProblem("empty");
      };
      setListening(true);
      engine.start();
    } catch {
      session.current = null;
      setListening(false);
      setProblem("failed");
    }
  }

  return {
    supported: !!Recognizer,
    listening,
    problem,
    start,
    cancel,
    stop: () => session.current?.engine.stop(),
  };
}
