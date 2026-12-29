import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent } from "@testing-library/preact";
import { FriendsPane } from "../../apps/reader-web/src/components/social/FriendsPane";
import { connectViaHome } from "../../apps/reader-web/src/session";
import { createTestReaderState } from "../helpers/createTestReaderState";
import { renderInHost } from "../helpers/TestHost";

vi.mock("../../apps/reader-web/src/session", async (original) => ({
  ...(await original<object>()),
  HOME_SIGNIN_AVAILABLE: true,
  connectViaHome: vi.fn(),
}));

afterEach(() => vi.clearAllMocks());

describe("reading the Faithnet friends list", () => {
  it("renews a missing permission from Friends and loads the same account's mutual friends", async () => {
    const { state, backend, session } = await createTestReaderState();
    state.ui.pane.value = "friends";
    const renewed = { ...session!, token: "renewed-token", wire: true };
    vi.mocked(connectViaHome).mockResolvedValue(renewed);
    const contacts = vi.spyOn(backend!, "contacts");
    vi.spyOn(backend!, "friends").mockImplementation(async () => {
      if (state.session.value?.token !== renewed.token)
        throw new Error(
          "this workspace holds no permission to ask your agent — sign in again to let it keep your Library"
        );
      return {
        friends: [
          { agent: "0x" + "22".repeat(20), name: null },
          { agent: "0x" + "65".repeat(20), name: "Ruth" },
        ],
        requests: [],
        requested: [{ agent: "0x" + "33".repeat(20), name: "Dan" }],
      };
    });
    const page = renderInHost(<FriendsPane state={state} />);
    const reconnect = await page.findByRole("button", {
      name: "Sign in again",
    });
    expect(page.queryByText(/No friends yet|this workspace holds/i)).toBeNull();
    expect(contacts).not.toHaveBeenCalled();
    fireEvent.click(reconnect);
    const friend = await page.findByRole("button", {
      name: "Remove Ruth as a friend",
    });
    expect(connectViaHome).toHaveBeenCalledWith(
      "faithnet",
      expect.any(Function),
      expect.objectContaining({ renewFor: session!.sub })
    );
    const list = friend.closest("ul")!;
    expect(list.querySelectorAll("li")).toHaveLength(2);
    expect(list.textContent).not.toContain("Dan");
    expect(state.ui.pane.value).toBe("friends");
    expect(page.queryByRole("button", { name: "Sign in again" })).toBeNull();
  });

  it("offers a retry after a failed read and shows empty only after a successful empty reply", async () => {
    const { state, backend } = await createTestReaderState();
    let finish!: () => void;
    const read = vi
      .spyOn(backend!, "friends")
      .mockRejectedValueOnce(new Error("unavailable"));
    read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ friends: [], requested: [], requests: [] });
        })
    );
    const contacts = vi.spyOn(backend!, "contacts");
    const page = renderInHost(<FriendsPane state={state} />);
    const retry = await page.findByRole("button", { name: "Try again" });
    expect(page.queryByText(/No friends yet/)).toBeNull();
    fireEvent.click(retry);
    await page.findByText("Loading…");
    expect(page.queryByText(/No friends yet/)).toBeNull();
    finish();
    await page.findByText(/No friends yet/);
    backend!.friendsView = {
      friends: [{ agent: "0x" + "44".repeat(20), name: "Miriam" }],
      requests: [],
      requested: [],
    };
    fireEvent(document, new Event("visibilitychange"));
    await page.findByRole("button", { name: "Remove Miriam as a friend" });
    expect(contacts).not.toHaveBeenCalled();
  });
});
