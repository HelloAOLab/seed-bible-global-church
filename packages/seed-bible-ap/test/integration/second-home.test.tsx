// Signed in from AP1: the account page names that Home, offers the Scripture agent's members' service and says what is
// not for them; a town reader sees none of it.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "@testing-library/preact";
import { createA2aBackend } from "../../apps/reader-web/src/backend/a2a";
import { FriendInviteDialog } from "../../apps/reader-web/src/components/social/FriendInviteDialog";
import { FromFriends } from "../../apps/reader-web/src/components/social/FromFriends";
import { SessionPane } from "../../apps/reader-web/src/components/sessions/SessionPane";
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

  it("sends no presence traffic for AP1 and still permits Faithnet presence", async () => {
    let session = ap1 as ReturnType<typeof sessionFor>;
    const send = vi.fn(async () => Response.json({ ok: true, friends: [] }));
    const backend = createA2aBackend(() => session, send);
    await backend.presenceBeat({ scope: "JHN.1" });
    await backend.presenceBeat({ gone: true });
    expect(await backend.presenceFriends()).toEqual([]);
    expect(send).not.toHaveBeenCalled();
    session = sessionFor(TEST_READER);
    await backend.presenceBeat({ scope: "JHN.1" });
    await backend.presenceFriends();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("avoids loading town releases and handling a friend link as an AP1 account", async () => {
    const { state } = await createTestReaderState({ session: ap1 });
    const refresh = vi.spyOn(state.today, "refresh");
    state.friendship.invite.value = { agent: TEST_READER.agent, name: "Ruth" };
    const page = renderInHost(
      <>
        <FromFriends state={state} kinds={["playlist"]} heading="Friends" />
        <FriendInviteDialog state={state} />
      </>
    );
    expect(refresh).not.toHaveBeenCalled();
    expect(page.container.textContent).toContain("Yours is in another town");
    expect(page.queryByRole("button", { name: /add friend/i })).toBeNull();
  });

  it("keeps a session link closed on AP1 both at startup and after sign-in", async () => {
    const { state } = await createTestReaderState({
      session: ap1,
      url: "/?session=study&code=ABCD",
    });
    const join = vi.spyOn(state.live, "join");
    const stop = await state.start();
    try {
      expect(state.ui.pane.value).toBe("session");
      expect(join).not.toHaveBeenCalled();
      const page = renderInHost(<SessionPane state={state} />);
      expect(page.container.textContent).toContain(
        "live sessions and publishing"
      );
      expect(page.queryByRole("button", { name: "Join" })).toBeNull();
      state.ui.pendingJoin.value = { sessionId: "study", code: "ABCD" };
      await state.signIn(ap1);
      expect(state.ui.pendingJoin.value).toBeNull();
      expect(join).not.toHaveBeenCalled();
    } finally {
      stop();
      history.replaceState(null, "", "/");
    }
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
