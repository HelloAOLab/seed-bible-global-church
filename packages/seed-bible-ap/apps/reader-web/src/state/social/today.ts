// TODAY — ported in outline from packages/seed-bible TodayManager (docs/porting/TodayManager.md): where to resume,
// your recent bookmarks and saves, and what your friends released (their public slices through the registry —
// hard-problems §4 layer 1; fan-in by owner, never a read of their Libraries). Friends are the Home's friends —
// mutual contacts (`person.friend.list`) — with the plain contacts as the stand-in where the agent lacks that read.
import { computed, signal } from "@preact/signals";
import {
  BackendError,
  type Friend,
  type FriendsView,
  type ReaderBackend,
} from "../../backend/ReaderBackend";
import type { FriendProfile } from "./profile";
import type { ReaderStores } from "../../backend/offline/db";
import type { Offering } from "./discover";

export interface Contact {
  contact: string;
  name: string | null;
  role?: string;
  status?: string;
  mutual?: boolean;
  since?: string;
}

const KEY = "contacts";
const FRIENDS_KEY = "friends";

const toContact = (f: Friend): Contact => ({
  contact: f.agent,
  name: f.name,
  role: "friend",
  mutual: true,
  ...(f.since ? { since: f.since } : {}),
});

export function createToday(backend: ReaderBackend, stores: ReaderStores) {
  const contacts = signal<Contact[]>([]);
  const contactsError = signal<string | null>(null);
  const contactsStatus = signal<
    "idle" | "loading" | "ready" | "reconnect" | "error"
  >("idle");
  const contactsLoading = computed(() => contactsStatus.value === "loading");
  /** The Home's friends view; null until read (or when the agent has no friends read — contacts stand in). */
  const friendsView = signal<FriendsView | null>(null);
  const feed = signal<Offering[]>([]);
  const feedError = signal<string | null>(null);
  const feedLoading = signal(false);
  const loadedFor = signal<string | null>(null);

  void stores.prefs.get(KEY).then((v) => {
    if (contactsStatus.peek() !== "ready" && Array.isArray(v))
      contacts.value = v as Contact[];
  });
  void stores.prefs.get(FRIENDS_KEY).then((v) => {
    if (
      !friendsView.peek() &&
      v &&
      typeof v === "object" &&
      Array.isArray((v as FriendsView).friends)
    )
      friendsView.value = v as FriendsView;
  });

  /** Who the feed follows: the mutual friends when the Home answers that read, else every contact. */
  const friends = computed<Contact[]>(() =>
    friendsView.value
      ? friendsView.value.friends.map(toContact)
      : contacts.value.filter((c) => (c.status ?? "active") !== "removed")
  );
  /** People who added the reader and are waiting to be added back (empty on the contacts stand-in). */
  const requests = computed<Friend[]>(() => friendsView.value?.requests ?? []);
  /** People the reader added who have not added them back. */
  const requested = computed<Friend[]>(
    () => friendsView.value?.requested ?? []
  );
  /** Friends' profiles by agent address: first what their own Home profile says (its name and photo, read under the
   *  grant their friendship offer gave), then what they published (kind profile in their recent releases) where the
   *  Home profile says nothing. */
  const profiles = computed<Record<string, FriendProfile>>(() => {
    const out: Record<string, FriendProfile> = {};
    for (const f of [
      ...(friendsView.value?.friends ?? []),
      ...(friendsView.value?.requests ?? []),
    ]) {
      if (!f.profileName && !f.photo) continue;
      out[f.agent.toLowerCase()] = {
        ...(f.profileName ? { displayName: f.profileName } : {}),
        ...(f.photo ? { picture: f.photo } : {}),
      };
    }
    const published = new Set<string>();
    for (const o of feed.value) {
      if (o.kind !== "profile") continue;
      const w = (o.descriptor as { work?: FriendProfile }).work ?? {};
      const key = o.owner.toLowerCase();
      if (published.has(key)) continue; // the newest release only
      published.add(key);
      const home = out[key] ?? {};
      out[key] = {
        ...(w.displayName ? { displayName: w.displayName } : {}),
        ...(w.about ? { about: w.about } : {}),
        ...(w.picture ? { picture: w.picture } : {}),
        ...home,
      };
    }
    return out;
  });
  /** What friends released, profiles aside (those are shown with the friend, not as releases). */
  const releases = computed(() =>
    feed.value.filter((o) => o.kind !== "profile")
  );

  /** The read in flight: a read takes 10–20 s and a watch asks every few seconds, so asks share one read instead of
   *  piling up behind each other (seen live: a pile that never let the list show). */
  let inFlight: Promise<FriendsView | null> | null = null;
  function refreshContacts(): Promise<FriendsView | null> {
    if (!inFlight)
      inFlight = readContacts().finally(() => {
        inFlight = null;
      });
    return inFlight;
  }
  async function readContacts(): Promise<FriendsView | null> {
    if (!backend.identity()) {
      contacts.value = [];
      contactsStatus.value = "idle";
      contactsError.value = null;
      friendsView.value = null; // signed out: nobody's friends stay on the device's screen
      return null;
    }
    contactsStatus.value = "loading";
    contactsError.value = null;
    try {
      // The friends read first. The contacts read is only the stand-in for an agent without it (an older playbook):
      // a Home that has friends has no contacts read any more (2026-10-26: person.contact.list now answers as the
      // friends read, with no contacts in it), so it is not asked when the friends read answered.
      let roster: FriendsView | null = null;
      try {
        roster = await backend.friends();
        friendsView.value = roster;
      } catch (e) {
        // Only an agent missing the friends tool needs the older contacts read.
        const message = e instanceof Error ? e.message : String(e);
        if (
          friendsView.value ||
          !/\b(person\.friend\.list|seed\.workspace\.friends)\b/.test(
            message
          ) ||
          !/unknown[_ ]tool|not exposed by this agent|does not offer/i.test(
            message
          )
        )
          throw e;
        contacts.value = await backend.contacts();
      }
      contactsStatus.value = "ready";
      if (roster) await stores.prefs.set(FRIENDS_KEY, roster).catch(() => {});
      else await stores.prefs.set(KEY, contacts.value).catch(() => {});
      return roster;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      contactsError.value = message;
      contactsStatus.value =
        (e instanceof BackendError && e.code === "signed-out") ||
        /no permission to ask your agent|sign in again|no longer accepts|no wire/i.test(
          message
        )
          ? "reconnect"
          : "error";
      return null;
    }
  }

  /** The friends' recent public slices, newest first. */
  async function refreshFeed() {
    const owners = friends.value.map((c) => c.contact);
    if (!owners.length) {
      feed.value = [];
      return;
    }
    feedLoading.value = true;
    feedError.value = null;
    try {
      feed.value = await backend.discover({ owners });
      loadedFor.value = new Date().toISOString();
    } catch (e) {
      feedError.value = e instanceof Error ? e.message : String(e);
    } finally {
      feedLoading.value = false;
    }
  }

  async function refresh() {
    await refreshContacts();
    await refreshFeed();
  }

  return {
    contacts,
    friends,
    friendsView,
    requests,
    requested,
    profiles,
    releases,
    contactsError,
    contactsLoading,
    contactsStatus,
    feed,
    feedError,
    feedLoading,
    loadedFor,
    refresh,
    refreshContacts,
    refreshFeed,
  };
}

export type Today = ReturnType<typeof createToday>;
