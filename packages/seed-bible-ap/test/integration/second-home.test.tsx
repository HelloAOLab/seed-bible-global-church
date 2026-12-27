// Signed in from AP1: the account page names that Home, offers the Scripture agent's members' service and says what is
// not for them; a town reader sees none of it.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "@testing-library/preact";
import { AccountCard } from "../../apps/reader-web/src/components/chrome/AccountPane";
import { ScriptureMembersCard } from "../../apps/reader-web/src/components/library/ScriptureMembersCard";
import { homeOf, isTownsPerson } from "../../apps/reader-web/src/session";
import {
  createTestReaderState,
  sessionFor,
  TEST_READER,
} from "../helpers/createTestReaderState";
import { renderInHost } from "../helpers/TestHost";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const ap1 = {
  ...sessionFor(TEST_READER),
  estate: "ap1" as const,
  sub: `eip155:3432073:${TEST_READER.agent}`,
};

describe("a person whose Home is AP1", () => {
  it("is of their own Home, not the town's", () => {
    expect(homeOf(ap1).home).toBe("https://ap1.agenticprimitives.net");
    expect(isTownsPerson(ap1)).toBe(false);
    expect(isTownsPerson(sessionFor(TEST_READER))).toBe(true);
  });

  it("sees their Home, what is not for them, and the members' service", async () => {
    const { state } = await createTestReaderState({ session: ap1 });
    const a = renderInHost(<AccountCard state={state} />);
    expect(a.container.textContent).toContain("AP1");
    expect(a.container.textContent).toContain(
      "Friends, live sessions and publishing are for people"
    );
    const m = renderInHost(<ScriptureMembersCard state={state} />);
    expect(m.getByRole("button", { name: "Ask my agent" })).toBeTruthy();
    expect(m.container.textContent).toContain("For members of AP1");
    state.scriptureMembers.state.value = "waiting";
    await vi.waitFor(() =>
      expect(
        m.getByRole("link", { name: "Open your Home" }).getAttribute("href")
      ).toBe("https://ap1.agenticprimitives.net/")
    );
  });

  it("a town reader sees neither", async () => {
    const { state } = await createTestReaderState({});
    const m = renderInHost(<ScriptureMembersCard state={state} />);
    expect(m.container.textContent).toBe("");
    const a = renderInHost(<AccountCard state={state} />);
    expect(a.container.textContent).not.toContain(
      "Friends, live sessions and publishing"
    );
  });
});
