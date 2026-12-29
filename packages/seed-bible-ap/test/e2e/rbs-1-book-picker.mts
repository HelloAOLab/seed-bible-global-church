/** Run with tsx against the published reader. The saved-reader case seeds the original
 * Philippians-only cache entry, then opens the same picker readers use. */
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { A2A, FlowContext } from "./harness";
import { verseText } from "../../lib/scripture/verify";

const browser = await chromium.launch();
try {
  for (const [label, width] of [
    ["desktop", 1280],
    ["phone", 390],
    ["saved reader", 1280],
  ] as const) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      isMobile: width === 390,
      hasTouch: width === 390,
    });
    try {
      const page = await context.newPage();
      const flow = new FlowContext(browser, context, page);
      page.setDefaultTimeout(18000);
      await page.addLocatorHandler(page.locator(".sb-tutorial-prompt"), () =>
        page.locator(".sb-tutorial-prompt-btn-secondary").click()
      );
      await flow.open("/en/BSB/philippians/3");
      const listUrl = A2A + "/bible/api/rbs-1/books.json";
      const current = await (await context.request.get(listUrl)).json();
      const publishedJohn = current.books.find(
        (book: { id: string }) => book.id === "JHN"
      );
      assert(
        publishedJohn?.firstChapterNumber === 1 &&
          publishedJohn.lastChapterNumber >= 4
      );
      const chapters = Array.from(
        { length: publishedJohn.numberOfChapters },
        (_, i) => i + 1
      );
      if (label === "saved reader") {
        const previous = structuredClone(current);
        previous.books = previous.books.filter(
          (b: { id: string }) => b.id === "PHP"
        );
        Object.assign(previous.translation, {
          numberOfBooks: 1,
          totalNumberOfChapters: 4,
          totalNumberOfVerses: 104,
        });
        await page.evaluate(
          async ({ url, previous }) => {
            await navigator.serviceWorker.ready;
            if (!navigator.serviceWorker.controller)
              await new Promise<void>((resolve) =>
                navigator.serviceWorker.addEventListener(
                  "controllerchange",
                  () => resolve(),
                  { once: true }
                )
              );
            const cache = await caches.open("sb-bible-api");
            for (const key of [url, url + "?view=current"]) {
              await cache.put(key, Response.json(previous));
              const old = await (await cache.match(key))!.json();
              if (old.books.length !== 1)
                throw Error("Old book list was not stored");
            }
          },
          { url: listUrl, previous }
        );
      }

      await page
        .getByRole("button", { name: /Change translation/ })
        .filter({ visible: true })
        .first()
        .click();
      const english = page
        .locator(".sb-translation-list-language:visible")
        .filter({ hasText: /^English/ })
        .first();
      if ((await english.getAttribute("aria-expanded")) !== "true")
        await english.click();
      const editions = english
        .locator("xpath=following-sibling::div[1]")
        .getByRole("option");
      assert(
        await editions
          .filter({
            has: page.locator(".translation-description", {
              hasText: /^RBS \(/,
            }),
          })
          .isVisible()
      );
      await editions
        .filter({
          has: page.locator(".translation-description", {
            hasText: /^RBS-1 \(/,
          }),
        })
        .click();
      await page.waitForURL("**/en/rbs-1/philippians/3");
      for (const chapter of chapters) {
        const panel = page.locator(".sb-selector-overlay.open");
        if (!(await panel.isVisible())) {
          await page
            .locator(
              ".sb-bible-reader-title:visible, .sb-reader-floating-nav-label:visible"
            )
            .first()
            .click();
        }
        await panel.locator("#booktab-PHP").waitFor();
        const john = panel.locator("#booktab-JHN");
        await john.waitFor();
        if ((await john.getAttribute("aria-expanded")) !== "true")
          await john.click();
        await panel
          .locator("#chapter-btn-" + publishedJohn.lastChapterNumber)
          .waitFor();
        assert.equal(
          await panel
            .locator(".show-sidebar-chapter .chapter-btn:visible")
            .count(),
          chapters.length
        );
        await panel.locator("#chapter-btn-" + chapter).click();
        await page.waitForURL("**/en/rbs-1/john/" + chapter);
        const published = await (
          await context.request.get(
            A2A + "/bible/api/rbs-1/JHN/" + chapter + ".json"
          )
        ).json();
        const first = published.chapter.content.find(
          (entry: { type: string; number?: number }) =>
            entry.type === "verse" && entry.number === 1
        );
        const expected = verseText(first.content).replace(/\s+/g, " ").trim();
        const displayed = page
          .locator('.sb-bible-reader-active [data-verse-number="1"]:visible')
          .first();
        await displayed.waitFor();
        await page.waitForFunction(
          (text) =>
            Array.from(
              document.querySelectorAll(
                '.sb-bible-reader-active [data-verse-number="1"]'
              )
            ).some((el) => el.textContent?.replace(/\s+/g, " ").includes(text)),
          expected
        );
        await page.waitForFunction(() =>
          Array.from(document.querySelectorAll("button")).some(
            (el) =>
              /Scripture check: Verified/i.test(
                el.getAttribute("aria-label") ?? ""
              ) || /Verified/.test(el.title)
          )
        );
      }
      console.log(
        label +
          ": English picker showed RBS and RBS-1; opened John 1–" +
          publishedJohn.lastChapterNumber +
          " with matching text and verified signatures."
      );
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
