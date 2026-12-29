// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/preact";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EnglishTranslationStudy } from "../../../apps/reader-web/src/extensions/interpretations/TranslationStudy";
import study from "../../../apps/reader-a2a/src/routes/philippians-study.json";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
describe("why these words", () => {
  it("opens the selected verse and switches between the cited writing and translation evidence", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(study[2]))
    );
    render(<EnglishTranslationStudy chapter={3} verse={20} />);
    await screen.findByText("Ancient writers behind “citizenship”");
    const cited = screen
      .getByText("Ancient writers behind “citizenship”")
      .closest("details")!;
    expect(
      within(cited).getByText(/Josephus, Antiquities 12.2.13/)
    ).toBeTruthy();
    expect(
      screen.getByText("What happened when the Greek changed?")
    ).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "19" } });
    await waitFor(() =>
      expect(
        screen.queryByText("What happened when the Greek changed?")
      ).toBeNull()
    );
    expect(screen.getByText(study[2]!.verses[18]!.greek)).toBeTruthy();
  });
  it("allows the reader to recover from a failed fetch", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(Response.json(study[0]));
    vi.stubGlobal("fetch", fetch);
    render(<EnglishTranslationStudy chapter={1} verse={3} />);
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    expect(
      await screen.findByText(/During revision the checker displayed/)
    ).toBeTruthy();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
