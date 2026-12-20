// Run the synthesizer off the UI thread. Its data and code come from this
// Reader build only, and a stopped or replaced answer terminates the worker.
import engineUrl from "espeak-ng/dist/espeak-ng.js?url";
import dataUrl from "espeak-ng/dist/espeak-ng.wasm?url";

export type SpeechRequest =
  | { language: "grc" | "en" | "es"; text: string }
  | { language: "arc"; phones: string };

type Engine = (options: {
  locateFile: () => string;
  arguments: string[];
}) => Promise<{ FS: { readFile: (path: string) => Uint8Array } }>;

self.onmessage = async ({ data }: MessageEvent<SpeechRequest>) => {
  try {
    const { default: synthesize }: { default: Engine } = await import(
      /* @vite-ignore */ engineUrl
    );
    const voice =
      data.language === "arc" || data.language === "en"
        ? "en-us"
        : data.language;
    // Only the pronunciation table may supply phonemes. The displayed
    // text is plain text, never synthesis markup or command options.
    const text =
      data.language === "arc"
        ? "[[" + data.phones + "]]"
        : data.text
            .replace(/[\[\]\x00-\x1F]+/g, " ")
            .replace(/;/g, data.language === "grc" ? "?" : ";");
    const engine = await synthesize({
      locateFile: () => dataUrl,
      arguments: [
        "-w",
        "reply.wav",
        "-v",
        voice,
        "-s",
        data.language === "en" ? "155" : "140",
        "--",
        text,
      ],
    });
    const wave = engine.FS.readFile("reply.wav").slice();
    self.postMessage(wave.buffer, { transfer: [wave.buffer] });
  } catch {
    self.postMessage(null);
  }
};
