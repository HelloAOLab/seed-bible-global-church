import { useEffect, useRef, useState } from "preact/hooks";

interface Result {
  0: { transcript: string };
  isFinal?: boolean;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: (event: { results: ArrayLike<Result> }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
}
type RecognitionConstructor = new () => Recognition;
type Problem = "permission" | "failed" | "empty" | "limit";
type Session = {
  original: string;
  text: string;
  engine?: Recognition;
  timer?: ReturnType<typeof setTimeout>;
  finishing?: boolean;
  send?: (text: string) => void;
  silent: number;
};

export function useAskMicrophone(
  locale: string,
  setText: (value: string) => void
) {
  const api = globalThis as typeof globalThis & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  const Recognizer = api.SpeechRecognition ?? api.webkitSpeechRecognition;
  const session = useRef<Session | null>(null);
  const [listening, setListening] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

  function release() {
    const s = session.current;
    session.current = null;
    clearTimeout(s?.timer);
    try {
      s?.engine?.abort();
    } catch {
      /* already closed */
    }
  }
  function finish(s: Session, error?: Problem) {
    if (session.current !== s) return;
    release();
    setListening(false);
    setSending(false);
    setProblem(error ?? (s.text === s.original ? "empty" : null));
    // A tap on Ask owns this session only. Cancel, unmount, hiding the
    // page or exceeding the limit must never send a partial question.
    if (!error && !document.hidden && s.text.trim()) s.send?.(s.text);
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden && session.current) finish(session.current);
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      release();
    };
  }, []);

  function cancel() {
    if (session.current) setText(session.current.original);
    release();
    setListening(false);
    setSending(false);
    setProblem(null);
  }

  function listen(s: Session) {
    if (!Recognizer || session.current !== s || s.finishing) return;
    try {
      const engine = new Recognizer();
      s.engine = engine;
      const before = s.text;
      const current = () => session.current === s && s.engine === engine;
      engine.lang = locale.startsWith("en") ? "en-US" : locale;
      engine.continuous = true;
      engine.interimResults = true;
      engine.onresult = ({ results }) => {
        if (!current()) return;
        // Each result list covers just this recognition session. Rebuild its
        // mutable tail on every correction, keeping earlier sessions intact.
        const phrase = Array.from(results, (r) => r[0].transcript.trim())
          .filter(Boolean)
          .join(" ");
        if (!phrase) return;
        const full = [before.trimEnd(), phrase].filter(Boolean).join(" ");
        s.text = full.slice(0, 2000);
        setText(s.text);
        if (full.length >= 2000) finish(s, "limit");
      };
      engine.onerror = ({ error }) => {
        if (!current()) return;
        if (s.finishing) return finish(s);
        if (error === "no-speech") return; // The following end event owns any restart.
        finish(
          s,
          ["not-allowed", "service-not-allowed"].includes(error)
            ? "permission"
            : "failed"
        );
      };
      engine.onend = () => {
        if (!current()) return;
        s.engine = undefined;
        if (s.finishing || document.hidden) return finish(s);
        // Mobile recognizers can close at a pause even in continuous mode.
        // Stop a broken recognizer from cycling indefinitely without any speech.
        s.silent = s.text === before ? s.silent + 1 : 0;
        if (s.silent >= 3) return finish(s);
        s.timer = setTimeout(() => listen(s), 150);
      };
      engine.start();
    } catch {
      finish(s, "failed");
    }
  }

  function start(original: string) {
    if (!Recognizer || session.current) return;
    if (original.length >= 2000) return setProblem("limit");
    const s = { original, text: original, silent: 0 };
    session.current = s;
    setListening(true);
    setProblem(null);
    listen(s);
  }

  function stop(send?: (text: string) => void) {
    const s = session.current;
    if (!s) return;
    if (send && !s.send) {
      s.send = send;
      setSending(true);
    }
    if (s.finishing) return;
    s.finishing = true;
    if (!s.engine) return finish(s);
    // stop() may still deliver the final corrected transcript before onend.
    s.timer = setTimeout(() => finish(s), 1500);
    try {
      s.engine.stop();
    } catch {
      finish(s);
    }
  }
  return {
    supported: !!Recognizer,
    listening,
    sending,
    problem,
    start,
    cancel,
    stop,
    // Completion callbacks can still hold the render from before stop().
    isActive: () => session.current !== null,
  };
}
