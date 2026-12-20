import { useEffect, useRef, useState } from "preact/hooks";
import type { ReaderState } from "../../state";
import type { SpeechRequest } from "../../state/media/answerSpeech.worker";
import type { AramaicPhrase } from "./ask-pronunciation";

type Voice = "grc" | "en" | "es" | "arc" | "off";
type Reply = {
  answer?: string;
  greekAnswer?: string;
  phrases?: AramaicPhrase[];
};
const setting = (lang: string) => "sb.ask.reply-voice." + lang;
function preference(lang: string): Voice | undefined {
  try {
    const value = localStorage.getItem(setting(lang));
    if (value === "grc" || value === "arc" || value === "off" || value === lang)
      return value as Voice;
  } catch {
    /* Storage can be disabled. */
  }
}

export function useAskVoice(state: ReaderState, spanish: boolean) {
  const local: "es" | "en" = spanish ? "es" : "en";
  const [choice, setChoice] = useState<Voice | undefined>(() =>
    preference(local)
  );
  const [dictating, setDictating] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const run = useRef<(() => void) | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const greek = state.tts.canSpeakLanguage("grc")
    ? "grc"
    : state.tts.canSpeakLanguage("el-GR")
      ? "el-GR"
      : null;
  const regional = state.tts.canSpeakLanguage(local);
  const selected = choice ?? (dictating ? (greek ? "grc" : local) : "off");

  // The Ask tap may be the last user gesture for several seconds. Unlock
  // Web Audio here, before waiting for the service or a microphone flush.
  function prepare() {
    if (typeof AudioContext === "undefined") return;
    try {
      const ctx = (audio.current ??= new AudioContext());
      if (ctx.state !== "running") void ctx.resume().catch(() => {});
    } catch {
      /* Device speech can still be available. */
    }
  }

  function stop() {
    const cancel = run.current;
    run.current = null;
    cancel?.();
    setPlaying(null);
    setLoading(false);
    setFailed(null);
  }
  useEffect(
    () => () => {
      const cancel = run.current;
      run.current = null;
      cancel?.();
      void audio.current?.close().catch(() => {});
    },
    []
  );

  function select(next: Voice) {
    stop();
    setChoice(next);
    try {
      localStorage.setItem(setting(local), next);
    } catch {
      /* Keep the in-memory selection. */
    }
    if (next !== "off") prepare();
  }

  function play(key: string, request: SpeechRequest) {
    if (playing === key && run.current) {
      stop();
      return;
    }
    stop();
    state.playback.value.pause();
    setPlaying(key);
    const lang =
      request.language === "grc"
        ? greek
        : request.language === "arc"
          ? null
          : regional
            ? local
            : null;
    function builtIn(canRetry = true) {
      prepare();
      const ctx = audio.current;
      let worker: Worker | undefined;
      let node: AudioBufferSourceNode | undefined;
      let pending: ReturnType<typeof setTimeout> | undefined;
      const cancel = () => {
        clearTimeout(pending);
        worker?.terminate();
        node?.stop();
      };
      run.current = cancel;
      const finish = (error: boolean) => {
        if (run.current !== cancel) return;
        run.current = null;
        worker?.terminate();
        setLoading(false);
        setPlaying(null);
        if (error) setFailed(key);
      };
      // A failed module import is cached for the worker's lifetime. Retry
      // once in a fresh worker, only if this reply still owns playback.
      const loadFailed = () => {
        if (run.current !== cancel || pending !== undefined) return;
        worker?.terminate();
        if (!canRetry) return finish(true);
        pending = setTimeout(() => {
          if (run.current === cancel) builtIn(false);
        }, 450);
      };
      if (!ctx) return finish(true);
      try {
        setLoading(true);
        worker = new Worker(
          new URL("../../state/media/answerSpeech.worker.ts", import.meta.url),
          { type: "module" }
        );
        worker.onerror = loadFailed;
        worker.onmessage = async ({
          data,
        }: MessageEvent<ArrayBuffer | null>) => {
          if (run.current !== cancel) return;
          worker?.terminate();
          try {
            if (!data) return loadFailed();
            if (ctx.state !== "running") return finish(true);
            const buffer = await ctx.decodeAudioData(data);
            if (run.current !== cancel) return;
            node = ctx.createBufferSource();
            node.buffer = buffer;
            node.connect(ctx.destination);
            node.onended = () => finish(false);
            node.start();
            setLoading(false);
          } catch {
            finish(true);
          }
        };
        worker.postMessage(request);
      } catch {
        finish(true);
      }
    }
    if (!lang || request.language === "arc") return builtIn();
    const cancel = () => state.tts.stop();
    run.current = cancel;
    const retry = () => {
      if (run.current === cancel) builtIn();
    };
    try {
      state.tts.speak([{ number: 0, text: request.text }], {
        lang,
        onFinished: () => {
          if (run.current !== cancel) return;
          run.current = null;
          setPlaying(null);
        },
        onError: retry,
      });
    } catch {
      state.tts.stop();
      retry();
    }
  }

  function respond(index: number, reply: Reply) {
    if (selected === "off" || document.visibilityState === "hidden") return;
    if (selected === "arc" && reply.phrases?.length)
      return play(index + "-arc", {
        language: "arc",
        phones: reply.phrases.map((p) => p.phones).join(" || "),
      });
    if (selected === "grc" && reply.greekAnswer)
      return play(index + "-grc", { language: "grc", text: reply.greekAnswer });
    if (reply.answer)
      play(index + "-local", { language: local, text: reply.answer });
  }

  return {
    local,
    greek,
    regional,
    selected,
    select,
    playing,
    failed,
    loading,
    stop,
    play,
    prepare,
    respond,
    dictate: () => {
      setDictating(true);
      if (choice !== "off") prepare();
    },
  } as const;
}
