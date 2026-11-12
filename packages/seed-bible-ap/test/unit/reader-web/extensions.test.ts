// The extension host: an extension's init yields cleanups; enabling installs, disabling runs them; what it added
// (verse tools, Discover providers, toolbar items, panes) appears and disappears; the enabled set is remembered.
// Plus the pure parts of the ported extensions: cross-reference items, places, the companion's stream parser.
import { describe, expect, it } from "vitest";
import {
  createExtensionHost,
  type ExtensionRegistration,
} from "../../../apps/reader-web/src/extensions/host";
import { memoryStores } from "../../../apps/reader-web/src/backend/offline/db";
import {
  itemsFor,
  loadChapterReferences,
} from "../../../apps/reader-web/src/extensions/references";
import {} from "../../../apps/reader-web/src/extensions/locations";
import {
  cleanTradition,
  parseSse,
  renderAnswer,
  standpointOf,
  TRADITIONS,
  type AgentEvent,
} from "../../../apps/reader-web/src/extensions/companion";
import { render } from "preact-render-to-string";
import { h } from "preact";
import { crossReferenceItems } from "../../../apps/reader-a2a/src/routes/passage";
import { parseLocus } from "../../../lib/locus";
import type { ReaderState } from "../../../apps/reader-web/src/state";
import type { TranslationBookChapter } from "../../../apps/reader-web/src/backend/bible";

const fakeState = () =>
  ({ ui: { pane: { value: "none" as string } } }) as unknown as ReaderState;

describe("the extension host", () => {
  it("turns on a newly added default extension once for a reader with a saved set, and never one they turned off", async () => {
    const reg = (id: string, on = true) => ({
      id,
      label: id,
      defaultEnabled: on,
      init: function* () {},
    });
    // a reader who saved a set before the seen list existed: story on, twitch off
    const stores = memoryStores();
    await stores.prefs.set("extensions:enabled", ["compare", "story"]);
    const host = createExtensionHost(stores);
    for (const r of [
      reg("compare"),
      reg("twitch"),
      reg("story", false),
      reg("ontology"),
    ])
      host.register(r);
    await host.bind(fakeState());
    expect([...host.enabled.value].sort()).toEqual([
      "compare",
      "ontology",
      "story",
    ]);
    expect(
      ((await stores.prefs.get("extensions:seen")) as string[]).sort()
    ).toEqual(["compare", "ontology", "story", "twitch"]);
    // turned off afterwards: it stays off on the next visit
    await host.setEnabled("ontology", false);
    const again = createExtensionHost(stores);
    for (const r of [
      reg("compare"),
      reg("twitch"),
      reg("story", false),
      reg("ontology"),
      reg("later"),
    ])
      again.register(r);
    await again.bind(fakeState());
    expect([...again.enabled.value].sort()).toEqual([
      "compare",
      "later",
      "story",
    ]);
  });
  it("installs what is enabled, cleans up on disable, and remembers the set", async () => {
    const stores = memoryStores();
    const host = createExtensionHost(stores);
    const log: string[] = [];
    const ext: ExtensionRegistration = {
      id: "x",
      label: "X",
      init: function* (ctx) {
        log.push("init");
        yield ctx.tools.registerVerseTool({
          id: "x-tool",
          label: "X",
          icon: "star",
          onSelect: () => log.push("select"),
        });
        yield ctx.discover.registerProvider({
          id: "x-prov",
          label: "X",
          discover: async () => [],
        });
        yield ctx.toolbar.add({
          id: "x",
          label: "X",
          icon: "star",
          onSelect: () => ctx.panes.open("x"),
        });
        yield ctx.panes.register({
          id: "x",
          title: "X pane",
          render: () => null,
        });
        yield ctx.header.add({
          id: "x-head",
          label: "X",
          icon: "star",
          onSelect: (ref) => log.push(`header ${ref}`),
        });
        yield () => log.push("cleanup");
      },
    };
    const off: ExtensionRegistration = {
      id: "off",
      label: "Off",
      defaultEnabled: false,
      init: function* () {
        log.push("off-init");
      },
    };
    host.register(ext);
    host.register(off);
    const state = fakeState();
    await host.bind(state);
    expect(log).toEqual(["init"]);
    expect(host.verseTools.value.map((t) => t.id)).toEqual(["x-tool"]);
    expect(host.providers.value.map((p) => p.id)).toEqual(["x-prov"]);
    expect(host.toolbarItems.value).toHaveLength(1);
    expect(host.panes.value.map((p) => p.id)).toEqual(["x"]);
    host.toolbarItems.value[0]!.onSelect();
    expect(state.ui.pane.value).toBe("ext:x");
    expect(host.headerButtons.value.map((b) => b.id)).toEqual(["x-head"]);
    host.headerButtons.value[0]!.onSelect("JHN.3");
    expect(log).toEqual(["init", "header JHN.3"]);
    log.splice(1);

    await host.setEnabled("x", false);
    expect(log).toEqual(["init", "cleanup"]);
    expect(host.verseTools.value).toHaveLength(0);
    expect(host.providers.value).toHaveLength(0);
    expect(host.panes.value).toHaveLength(0);
    expect(host.headerButtons.value).toHaveLength(0);
    expect(await stores.prefs.get("extensions:enabled")).toEqual([]);

    await host.setEnabled("off", true);
    expect(log).toContain("off-init");
    const again = createExtensionHost(stores);
    again.register(ext);
    again.register(off);
    await again.bind(fakeState());
    expect([...again.enabled.value]).toEqual(["off"]);
  });

  it("keeps an extension that throws on init from taking the rest down", async () => {
    const host = createExtensionHost(memoryStores());
    host.register({
      id: "bad",
      label: "Bad",
      init: function* () {
        throw new Error("boom");
      },
    });
    host.register({
      id: "good",
      label: "Good",
      init: function* (ctx) {
        yield ctx.toolbar.add({
          id: "g",
          label: "G",
          icon: "g",
          onSelect: () => {},
        });
      },
    });
    await host.bind(fakeState());
    expect(host.errors.value["bad"]).toBe("boom");
    expect(host.toolbarItems.value).toHaveLength(1);
  });
});

describe("the ported extensions' pure parts", () => {
  it("cross-references: read once per chapter, listed for the selected verses by score", async () => {
    let fetches = 0;
    // The Bible API's real shape: each verse's references under `chapter.content`.
    const data = {
      dataset: { id: "open-cross-ref" },
      book: { id: "JHN" },
      chapter: {
        number: 3,
        content: [
          {
            verse: 16,
            references: [
              { book: "ROM", chapter: 5, verse: 8, score: 9 },
              { book: "1JN", chapter: 4, verse: 9, endVerse: 10, score: 12 },
            ],
          },
          { verse: 3, references: [{ book: "1PE", chapter: 1, verse: 23 }] },
        ],
      },
    };
    // reader-a2a's passage answer, made from that dataset by the server's own mapping.
    const chapter = parseLocus("JHN.3")!;
    const answer = {
      ok: true,
      locus: chapter,
      items: crossReferenceItems(chapter, 3, data),
      sources: { scripture: { ok: true, count: 3 } },
    };
    const fetchImpl = (async (url: RequestInfo | URL) => {
      fetches++;
      expect(String(url)).toMatch(/\/api\/passage\/JHN\.3$/);
      return new Response(JSON.stringify(answer), { status: 200 });
    }) as typeof fetch;
    const cache = memoryStores().chapters;
    const refs = (await loadChapterReferences("JHN", 3, cache, fetchImpl))!;
    await loadChapterReferences("JHN", 3, cache, fetchImpl);
    expect(fetches).toBe(1);
    const name = (id: string) =>
      ({ ROM: "Romans", "1JN": "1 John", "1PE": "1 Peter" })[id] ?? id;
    expect(itemsFor(refs, [16], name).map((i) => i.title)).toEqual([
      "1 John 4:9–10",
      "Romans 5:8",
    ]);
    expect(itemsFor(refs, [], name).map((i) => i.fromVerse)).toEqual([
      3, 16, 16,
    ]);
  });

  it("companion: the stream parser reads the scripture agent's events across chunk boundaries", () => {
    const ev = (data: Record<string, unknown>) =>
      `data: ${JSON.stringify({ jsonrpc: "2.0", id: 1, result: { message: { parts: [{ data }] } } })}\n\n`;
    const all =
      ev({
        event: "who",
        agent: "scripture-resolver.svc",
        model: "claude-haiku-5-5",
      }) +
      ev({ event: "delta", text: "For " }) +
      ev({ event: "delta", text: "God" });
    const seen: AgentEvent[] = [];
    let rest = parseSse(all.slice(0, 150), (e) => seen.push(e));
    rest = parseSse(rest + all.slice(150), (e) => seen.push(e));
    expect(seen.map((e) => e.event)).toEqual(["who", "delta", "delta"]);
    expect(
      seen
        .filter((e) => e.event === "delta")
        .map((e) => e.text)
        .join("")
    ).toBe("For God");
    expect(rest).toBe("");
  });

  it("companion: an answer's tags become source numbers and a struck sentence is struck with its reason", () => {
    const html = render(
      h(
        "p",
        null,
        ...renderAnswer(
          "Jesus answers his mother [E1]. ~~The verse says he rebuked her [E3].~~ *(struck: a later reading)* Done.",
          [{ id: "v", title: "John 2:4", layer: "text", kind: "scripture" }],
          { E1: "v", E3: "u" }
        )
      )
    );
    expect(html).toContain('<sup class="sb-companion-cite">1</sup>');
    expect(html).toContain(
      '<del class="sb-companion-struck" title="Struck by the check: a later reading">The verse says he rebuked her .</del>'
    );
  });

  it("companion: the standpoint that answered is read off the agent's payload, and only where it says", () => {
    expect(
      standpointOf({
        standpoint: { tradition: "Reformed", beforeDraft: "Reformed" },
        frame: { kind: "passage" },
      })
    ).toEqual({ standpoint: "Reformed", frameKind: "passage" });
    expect(standpointOf({ standpoint: { tradition: null } })).toEqual({
      standpoint: null,
      frameKind: null,
    });
    // the streamed ask-verse receipt carries no standpoint today: no line
    expect(standpointOf({ ok: true, answer: "…" })).toEqual({});
  });

  it('companion: "Reading from" holds one of the traditions, or none', () => {
    expect(TRADITIONS).toContain("Eastern Orthodox");
    expect(cleanTradition("Lutheran")).toBe("Lutheran");
    expect(cleanTradition("lutheran")).toBe("");
    expect(cleanTradition(null)).toBe("");
  });
});
