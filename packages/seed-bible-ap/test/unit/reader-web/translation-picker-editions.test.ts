import { describe, expect, it } from "vitest";
import type { Translation } from "../../../apps/reader-web/src/backend/bible";
import {
  filterTranslationGroups,
  groupTranslationsByLanguage,
  orderPickerTranslations,
} from "../../../apps/reader-web/src/state/reading/translationGrouping";

const editions = [
  ["BSB", 66],
  ["other-study", 1],
  ["rbs-1", 1],
  ["rbs", 66],
].map(
  ([id, numberOfBooks]) =>
    ({
      id,
      name: id,
      shortName: id,
      englishName: id,
      numberOfBooks,
      language: "eng",
      languageName: "English",
      languageEnglishName: "English",
    }) as Translation
);
describe("the English translation picker", () => {
  it.each(["BSB", "rbs", "rbs-1"])(
    "keeps both RBS entries at the top from %s",
    (id) => {
      const selectedTranslation = editions.find((entry) => entry.id === id);
      const { groups } = filterTranslationGroups({
        groups: groupTranslationsByLanguage(editions),
        query: "",
        viewMode: "complete",
        limit: 20,
        selectedTranslation,
      });
      expect(
        orderPickerTranslations(groups[0]!.translations, id).map(
          (entry) => entry.id
        )
      ).toEqual(["rbs", "rbs-1", "BSB"]);
    }
  );
});
