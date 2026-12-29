import type { VerseEvent } from "./scripture-ask-stream";

// Nestle 1904, one-based positions from the released wlc-ne1904 packets.
// These are pronunciation guides for expressions copied in Greek letters.
// The phonemes are approximations, never a translation of a reader answer.
// See https://journals.uco.es/cco/article/download/16890/16953?inline=1 and
// https://bible.usccb.org/bible/1corinthians/16 (note on 16:22).
const abba = { words: "Ἀββᾶ", phones: "ab'a:" };
const expressions = new Map([
  ["Mark.5.41", { at: 9, words: "Ταλιθὰ κούμ", phones: "tali:'Ta: k'u:m" }],
  ["Mark.7.34", { at: 10, words: "Ἐφφαθά", phones: "Ef fa'Ta:" }],
  ["Mark.14.36", { at: 3, ...abba }],
  [
    "Mark.15.34",
    {
      at: 10,
      words: "Ἐλωῒ Ἐλωῒ λεμὰ σαβαχθάνι",
      phones: "El'oI El'oI lE'ma: sabaxt'a:ni:",
    },
  ],
  ["Rom.8.15", { at: 16, ...abba }],
  ["Gal.4.6", { at: 18, ...abba }],
  ["1Cor.16.22", { at: 9, words: "Μαράνα θά", phones: "ma'rana: 'Ta:" }],
]);

export type AramaicPhrase = {
  verse: string;
  label: string;
  words: string;
  phones: string;
};

export function aramaicPhrases(
  readings: readonly VerseEvent[] = [],
  passages: readonly string[] = []
): AramaicPhrase[] {
  return readings.flatMap(({ verse, label, greek, stage, edition }) => {
    const entry = expressions.get(verse);
    if (
      !entry ||
      stage !== "read" ||
      edition !== "wlc-ne1904" ||
      !passages.includes(verse)
    )
      return [];
    const start = entry.at - 1;
    const words = greek
      .split(" ")
      .slice(start, start + entry.words.split(" ").length)
      .join(" ");
    if (words.normalize("NFC") !== entry.words.normalize("NFC")) return [];
    return [{ verse, label, words, phones: entry.phones }];
  });
}
