// "How this was answered" under an Ask answer, over the Scripture service's recorded traces.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent } from "@testing-library/preact";
import { renderInHost } from "../../../helpers/TestHost";
import { AskDiagnostics } from "../../../../apps/reader-web/src/components/reader/AskDiagnostics";
import memoryFind from "../../../fixtures/ask-diagnostics/memory-find.json";
import gap from "../../../fixtures/ask-diagnostics/gap-every-way.json";
import indexFind from "../../../fixtures/ask-diagnostics/index-find.json";
import peopleIndexGap from "../../../fixtures/ask-diagnostics/people-index-gap.json";
import groupPlan from "../../../fixtures/ask-diagnostics/group-plan-killed.json";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("AskDiagnostics", () => {
  it("is collapsed by default and opens with one click", () => {
    const r = renderInHost(<AskDiagnostics trace={memoryFind.diagnostics} />);
    const details = r.container.querySelector(
      "details.sb-ask-diag"
    ) as HTMLDetailsElement;
    expect(details.open).toBe(false);
    fireEvent.click(r.getByText("How this was answered"));
    details.open = true; // jsdom does not toggle <details> on a summary click
    expect(r.getByText("What worked")).toBeTruthy();
    expect(
      r.getByText(/The memory model suggested John and Aenon/)
    ).toBeTruthy();
  });

  it("draws the stages in order and the six ways of the passage finder, each with its status in words", () => {
    const r = renderInHost(<AskDiagnostics trace={gap.diagnostics} />);
    const flow = r.getByRole("list", { name: "Steps this run took" });
    const steps = [...flow.children].map(
      (li) => li.querySelector(".sb-diag-node-label")!.textContent
    );
    expect(steps).toEqual([
      "Load the playbook",
      "Lift the question into Koine Greek",
      "Record lookups (knowledge graph)",
      "Choose the plan",
      "Dedicated search",
      "Typed plan",
      "Passage finder",
      "Reopen the Greek passages",
      "Select claims from the Greek",
      "Write the answer",
      "Independent check",
      "Outcome",
    ]);
    const ways = r.getByRole("list", { name: "Passage finder" });
    const rows = [...ways.children].map((li) => [
      li.querySelector(".sb-diag-node-label")!.textContent,
      li
        .querySelector(".sb-diag-node-status")!
        .textContent!.split(" · ")[0]!
        .replace(/^[a-z_]+/, ""),
    ]);
    expect(rows).toEqual([
      ["1. Family relations from the knowledge graph", "Tried, nothing found"],
      ["2. Two names together", "Not tried"],
      ["3. A person plus cue words", "Tried, nothing found"],
      ["4. Ontology paths", "Tried, nothing found"],
      ["5. Memory-model keys", "Tried, nothing found"],
      ["6. Scene", "Not configured"],
    ]);
    expect(r.getByText("2 of 4 passage reads used")).toBeTruthy();
    // Model steps are marked as such, not by colour alone.
    expect(
      flow.querySelectorAll(".sb-diag-node.is-model").length
    ).toBeGreaterThan(0);
    expect(r.getAllByText("Model").length).toBeGreaterThan(0);
  });

  it("opens a way's detail panel from the keyboard-focusable button, with the exact memory prompt and reply", () => {
    const r = renderInHost(<AskDiagnostics trace={gap.diagnostics} />);
    const button = r.getByRole("button", { name: /5\. Memory-model keys/ });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    const panel = r.container.querySelector(
      "#" + button.getAttribute("aria-controls")!.replace(/\./g, "\\.")
    ) as HTMLElement;
    expect(panel.hidden).toBe(true);
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(panel.hidden).toBe(false);
    expect(panel.textContent).toContain("Τίς ἐστιν ὁ πατὴρ Ἰωάννου;");
    expect(panel.textContent).toContain("Παῦλος");
    expect(panel.textContent).toContain("leads only");
  });

  it("greys a step that did not run and says why", () => {
    const r = renderInHost(<AskDiagnostics trace={indexFind.diagnostics} />);
    const reader = r
      .getByRole("button", { name: /Reopen the Greek passages/ })
      .closest("li")!;
    expect(reader.className).toContain("is-not-taken");
    expect(reader.textContent).toContain("Not run");
  });

  it("shows the dedicated search that ended the run, its timed reads, and why the finder and typed plan did not run", () => {
    const r = renderInHost(
      <AskDiagnostics trace={peopleIndexGap.diagnostics} />
    );
    const node = (label: RegExp) =>
      r.getByRole("button", { name: label }).closest("li")!;
    expect(node(/Dedicated search/).textContent).toContain(
      "the people index (knowledge graph) was searched"
    );
    expect(node(/Record lookups/).textContent).toContain(
      "Look up the person and the asked relationship in the people index"
    );
    expect(node(/Passage finder/).textContent).toContain(
      "eligible, but not reached: the people-index lookup ended the run first"
    );
    expect(node(/Typed plan/).textContent).toContain(
      "not eligible: the people index identified Jesus"
    );
  });

  it("copies the diagnostics as JSON", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const r = renderInHost(<AskDiagnostics trace={memoryFind.diagnostics} />);
    fireEvent.click(r.getByRole("button", { name: "Copy diagnostics (JSON)" }));
    await vi.waitFor(() =>
      expect(r.getByText("Diagnostics copied.")).toBeTruthy()
    );
    expect(JSON.parse(writeText.mock.calls[0]![0])).toEqual(
      memoryFind.diagnostics
    );
  });

  it("shows the group research plan's member table under the dedicated search", () => {
    const r = renderInHost(<AskDiagnostics trace={groupPlan.diagnostics} />);
    const table = r.container.querySelector(".sb-diag-group-table")!;
    expect(
      table.closest(".sb-diag-node")!.querySelector(".sb-diag-node-label")!
        .textContent
    ).toBe("Dedicated search");
    expect(r.getByText("Apostles, Apostles (Post-Ascension)")).toBeTruthy();
    expect(r.getByText(/“disciples” read as the Twelve/)).toBeTruthy();
    const body = [...table.querySelectorAll("tbody tr")];
    expect(body).toHaveLength(14);
    const james = body.find(
      (tr) =>
        tr.textContent!.includes("Salome and Zebedee)") &&
        tr.textContent!.includes("Herod")
    )!;
    expect(james.textContent).toContain("killed");
    expect(james.textContent).toContain("by Herod (link unreviewed)");
    expect(james.textContent).toContain("Acts 12:2");
    expect(james.textContent).toContain(
      "as a pair (which is which is not recorded), 0.5"
    );
    expect(table.textContent).toContain("not of the Twelve; killed");
    expect(table.textContent).toContain("foretold, not narrated");
  });

  it("draws no member table when the run has none", () => {
    const r = renderInHost(<AskDiagnostics trace={memoryFind.diagnostics} />);
    expect(r.container.querySelector(".sb-diag-group-table")).toBeNull();
  });

  it("keeps an unknown version copyable without drawing it", () => {
    const r = renderInHost(
      <AskDiagnostics trace={{ schema: "ask-run-diagnostics/9" }} />
    );
    expect(r.getByText(/cannot be drawn here/)).toBeTruthy();
    expect(
      r.getByRole("button", { name: "Copy diagnostics (JSON)" })
    ).toBeTruthy();
  });
});

it("shows the actual research turn and its arguments on opening a gap's execution record", async () => {
  const trace = {
    ...gap.diagnostics,
    runRef: "run-troas",
    receipt: {
      research: {
        stop: "submitted",
        calls: [
          {
            turn: 2,
            id: "use-2",
            name: "submit_research",
            input: { open: [] },
            status: "returned",
            note: "",
          },
        ],
      },
    },
  };
  const r = renderInHost(<AskDiagnostics trace={trace} />);
  const panel = r.container.querySelector(
    "details.sb-ask-diag"
  ) as HTMLDetailsElement;
  panel.open = true;
  fireEvent(panel, new Event("toggle"));
  expect(r.getByText("run-troas")).toBeTruthy();
  expect(r.getByText(/Research turn 2/)).toBeTruthy();
  const details = r.getByText("Tool arguments, result and passage leads")
    .parentElement as HTMLDetailsElement;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  expect(JSON.parse(details.querySelector("pre")!.textContent!).input).toEqual({
    open: [],
  });
});

it("shows a verified scene word and a role that remains open", () => {
  const trace = structuredClone(memoryFind.diagnostics);
  Object.assign(trace.claims, {
    optionChecks: [
      {
        option: "Barabbas",
        from: ["memory checkpoint"],
        graph: {
          status: "scene and Greek word verified",
          seeds: ["Mark.15.7"],
          forward: [{ verse: "Mark.15.7" }],
          verified: [{ token: "Mark.15.7#3", standing: "unreviewed" }],
        },
        read: ["Mark.15.7"],
        claims: [],
        outcome: "no checked answer for this option",
      },
    ],
  });
  const r = renderInHost(<AskDiagnostics trace={trace} />);
  expect(r.getByText("Which possibilities did Ask check?")).toBeTruthy();
  expect(
    r.getByText("Barabbas · no checked answer for this option")
  ).toBeTruthy();
  expect(r.getByText("Mark.15.7#3 · unreviewed")).toBeTruthy();
});
