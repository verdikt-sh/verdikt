import type { StoredItem, StoredItemRef, StoredItemsInput } from "@repo/sdk";
import { defaultScheduler, notifyManager } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import {
  type FakeStorage,
  fakeStorage,
  scopeSettings,
  storageChoices,
  storageOverview,
  storedItem,
  storedItemsPage,
} from "~/__tests__/device-storage";
import type { FakeHostOverrides } from "~/__tests__/fake-host";
import { CONNECTED_TO_NORTHWIND, NORTHWIND_ID } from "~/__tests__/server-state";
import { renderStorage, stubStorageScreen } from "~/__tests__/storage-screens";
import { notify, notifyFailure, notifyWithAction } from "~/lib/notify";

const BROWSE = "/settings/storage/browse";

const MODULES = storedItem({
  kind: "ignored-files",
  id: "modules",
  name: "node_modules",
  bytes: 2_200_000_000,
  isPersonal: true,
  comesBack: "rebuilt",
});

const PLAN = storedItem({
  id: "plan",
  name: "Plan the limiter",
  bytes: 38_000_000,
  where: "both",
  comesBack: "server",
  organisationId: NORTHWIND_ID,
});

const EXPORT = storedItem({
  id: "export",
  name: "Export invoices",
  bytes: 22_000_000,
  where: "server",
  comesBack: "server",
  organisationId: NORTHWIND_ID,
});

const SCHEMA = storedItem({
  kind: "member-documents",
  id: "schema",
  name: "schema.csv",
  bytes: 4_000_000,
  taskTitle: "Read the plan",
  person: "Teammate",
  where: "both",
  comesBack: "server",
  organisationId: NORTHWIND_ID,
});

const ALL = [MODULES, PLAN, EXPORT, SCHEMA];

const host = vi.hoisted(() => {
  const nothing: { deviceStorage: object } = { deviceStorage: {} };
  return nothing;
});

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const { preferencesShowing } = await import("~/__tests__/server-state");
  return fakeHost({
    get deviceStorage() {
      return host.deviceStorage;
    },
    server: { get: () => Promise.resolve(CONNECTED_TO_NORTHWIND) },
    preference: { get: () => Promise.resolve(preferencesShowing(null)) },
  });
});

vi.mock("~/lib/notify", () => ({
  notify: vi.fn(),
  notifyWithAction: vi.fn(),
  notifyFailure: vi.fn(),
  notifySaveRefused: vi.fn(),
}));

function open({
  items = ALL,
  at = BROWSE,
  pinned = [],
  over = {},
}: {
  items?: readonly StoredItem[];
  pinned?: readonly StoredItemRef[];
  at?: string;
  over?: NonNullable<FakeHostOverrides["deviceStorage"]>;
} = {}) {
  const held: FakeStorage = {
    choices: storageChoices([scopeSettings(NORTHWIND_ID)], {
      pinned: [...pinned],
    }),
    overview: storageOverview(),
    items,
  };
  host.deviceStorage = fakeStorage(held, over);
  return { held, ...renderStorage(at) };
}

function rowOf(name: string): Promise<HTMLElement> {
  return screen.findByRole("row", { name: new RegExp(name) });
}

async function pick(name: string): Promise<void> {
  fireEvent.click(await screen.findByLabelText(`Select ${name}`));
}

function selection(): HTMLElement {
  return screen.getByLabelText("Selection");
}

function askToRemove(name: string | RegExp): Promise<HTMLElement> {
  fireEvent.click(within(selection()).getByRole("button", { name }));
  return screen.findByRole("dialog");
}

function confirmRemoval(dialog: HTMLElement): void {
  fireEvent.click(within(dialog).getByRole("button", { name: /^Remove/ }));
}

beforeEach(() => {
  vi.mocked(notify).mockReset();
  vi.mocked(notifyWithAction).mockReset();
  vi.mocked(notifyFailure).mockReset();
  return stubStorageScreen();
});

describe("the list", () => {
  it.each([
    { search: "?where=server", says: "Nothing is only on the server." },
    { search: "?where=server&q=plan", says: "Nothing matches." },
    { search: "", says: "Nothing matches." },
  ])("says '$says' when empty at '$search'", async ({ search, says }) => {
    open({ items: [], at: `${BROWSE}${search}` });

    expect(await screen.findByText(says)).toBeInTheDocument();
  });

  it("shows what is on this device, by kind, and its total", async () => {
    open();
    expect(await rowOf("node_modules")).toHaveTextContent("2.2 GB");
    expect(screen.getByText("Plan the limiter")).toBeInTheDocument();
    expect(screen.queryByText("Export invoices")).not.toBeInTheDocument();
    expect(screen.getByText(/^3 items, 2.2 GB/)).toBeInTheDocument();
    expect(
      screen.getByRole("rowheader", { name: "Files git ignores" }),
    ).toBeInTheDocument();
  });

  it("shows only what is on the server when asked", async () => {
    const { search } = open();
    fireEvent.click(
      await screen.findByRole("radio", { name: "Only on the server" }),
    );
    expect(await rowOf("Export invoices")).toBeInTheDocument();
    expect(screen.queryByText("node_modules")).not.toBeInTheDocument();
    expect(search()).toMatchObject({ where: "server" });
  });

  it("filters by what is typed, the name of a kind included", async () => {
    open();
    await rowOf("node_modules");
    fireEvent.change(screen.getByRole("searchbox", { name: "Filter" }), {
      target: { value: "git ignores" },
    });
    await waitFor(() => {
      expect(screen.queryByText("Plan the limiter")).not.toBeInTheDocument();
    });
    expect(screen.getByText("node_modules")).toBeInTheDocument();
  });

  it("groups and sorts as asked, and keeps it in the address", async () => {
    const { search } = open();
    await rowOf("node_modules");
    fireEvent.click(screen.getByRole("radio", { name: "Person" }));
    expect(
      await screen.findByRole("rowheader", { name: "Teammate" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Last used" }));
    await waitFor(() => {
      expect(search()).toMatchObject({ group: "person", sort: "used" });
    });
    expect(
      await screen.findByRole("columnheader", { name: "Last used" }),
    ).toHaveAttribute("aria-sort", "descending");
  });

  it("dims the rows of the order before while the next one is read", async () => {
    const held = { items: ALL };
    const next = Promise.withResolvers<null>();
    open({
      over: {
        items: async (asked) => {
          if (asked.sort === "used") {
            await next.promise;
          }
          return storedItemsPage(held.items, asked);
        },
      },
    });
    await rowOf("node_modules");
    const table = screen.getByRole("table", { name: "Stored items" });
    expect(table).toHaveAttribute("aria-busy", "false");

    fireEvent.click(screen.getByRole("button", { name: "Last used" }));

    await waitFor(() => {
      expect(table).toHaveAttribute("aria-busy", "true");
    });
    next.resolve(null);
    await waitFor(() => {
      expect(table).toHaveAttribute("aria-busy", "false");
    });
  });

  it("says when nothing matches", async () => {
    open({ at: `${BROWSE}?q=nowhere` });
    await waitFor(() => {
      expect(
        screen.queryByRole("status", { name: "Loading" }),
      ).not.toBeInTheDocument();
    });
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(await screen.findByText(/Nothing/)).toBeInTheDocument();
  });

  it("says it could not be read, and tries again", async () => {
    let attempts = 0;
    open({
      over: {
        items: (asked) => {
          attempts += 1;
          return attempts === 1
            ? Promise.reject(new Error("broken"))
            : Promise.resolve(storedItemsPage(ALL, asked));
        },
      },
    });
    expect(
      await screen.findByText("What is stored could not be read."),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await rowOf("node_modules")).toBeInTheDocument();
  });
});

describe("the selection", () => {
  it("asks before it removes even what the server gives back, with no undo", async () => {
    const { held } = open();
    await pick("Plan the limiter");
    const dialog = await askToRemove("Remove 38 MB from this Mac");
    expect(dialog).toHaveTextContent("Can come back");
    expect(dialog).toHaveTextContent("Removed at once, with no undo.");
    expect(held.items.find(({ id }) => id === "plan")?.where).toBe("both");
    confirmRemoval(dialog);
    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith("DEVICE_STORAGE.REMOVED", {
        size: "38 MB",
        device: "this Mac",
      });
    });
    expect(held.items.find(({ id }) => id === "plan")?.where).toBe("server");
    expect(notifyWithAction).not.toHaveBeenCalled();
  });

  it("says what is gone for good", async () => {
    const { held } = open({
      items: [
        storedItem({
          id: "alone",
          name: "Only here",
          where: "device",
          comesBack: "no",
        }),
        PLAN,
      ],
    });
    await pick("Only here");
    const dialog = await askToRemove(/^Remove/);
    expect(dialog).toHaveTextContent("Exists only on this MacGone for good.");
    expect(held.items).toHaveLength(2);
    confirmRemoval(dialog);
    await waitFor(() => {
      expect(held.items).toHaveLength(1);
    });
  });

  it("says when some of it stayed", async () => {
    open({
      over: { removeItems: () => Promise.resolve({ bytes: 0, count: 0 }) },
    });
    await pick("Plan the limiter");
    confirmRemoval(await askToRemove(/^Remove/));
    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith(
        "DEVICE_STORAGE.REMOVED_SOME",
        expect.objectContaining({ items: "1 item" }),
      );
    });
  });

  it("offers no removal of what is always kept", async () => {
    open({ items: [PLAN], pinned: [{ kind: PLAN.kind, id: PLAN.id }] });
    await pick("Plan the limiter");
    expect(
      within(selection()).getByText("1 item is always kept"),
    ).toBeInTheDocument();
    expect(
      within(selection()).queryByRole("button", { name: /^Remove/ }),
    ).not.toBeInTheDocument();
  });

  it("offers no selection of what the user can neither remove nor keep", async () => {
    open({
      items: [
        PLAN,
        storedItem({
          kind: "database",
          id: "app-files",
          name: "The app's own files",
          bytes: 9_000_000,
          taskId: null,
          person: null,
        }),
        storedItem({
          kind: "caches",
          id: "page-open",
          name: "In use while the app runs",
          bytes: 1_000_000,
          isHeldOpen: true,
        }),
      ],
    });
    await rowOf("The app's own files");
    await waitFor(() => {
      expect(
        screen.queryByLabelText("Select The app's own files"),
      ).not.toBeInTheDocument();
    });
    expect(
      screen.queryByLabelText("Select In use while the app runs"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByLabelText("Select all"));

    expect(
      within(selection()).getByText("1 selected, 38 MB"),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Select all")).toBeChecked();
  });

  it("calls the group of what is the user's own You", async () => {
    open({
      items: [{ ...PLAN, person: null }, SCHEMA],
      at: `${BROWSE}?group=person`,
    });

    expect(
      await screen.findByRole("rowheader", { name: "You" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("rowheader", { name: "Teammate" }),
    ).toBeInTheDocument();
  });

  it("gives the focus to the filter once what held it is gone", async () => {
    open();
    await pick("Plan the limiter");
    fireEvent.click(screen.getByText("Clear"));
    expect(screen.getByLabelText("Filter")).toHaveFocus();
  });

  it("puts the rows back when the removal fails", async () => {
    open({
      over: { removeItems: () => Promise.reject(new Error("refused")) },
    });
    await pick("Plan the limiter");
    confirmRemoval(await askToRemove(/^Remove/));
    await waitFor(() => {
      expect(notifyFailure).toHaveBeenCalled();
    });
    expect(await rowOf("Plan the limiter")).toBeInTheDocument();
  });

  it("always keeps an item, then no longer", async () => {
    const { held } = open();
    await pick("node_modules");
    fireEvent.click(
      within(selection()).getByRole("button", { name: "Always keep" }),
    );
    expect(await screen.findByText("Always kept")).toBeInTheDocument();
    await waitFor(() => {
      expect(held.choices.pinned).toEqual([
        { kind: "ignored-files", id: "modules" },
      ]);
    });
    fireEvent.click(
      within(selection()).getByRole("button", { name: "Stop always keeping" }),
    );
    await waitFor(() => {
      expect(held.choices.pinned).toEqual([]);
    });
    expect(screen.queryByText("Always kept")).not.toBeInTheDocument();
  });

  it.each([
    {
      of: "a worktree",
      item: MODULES,
      pin: { kind: "worktrees", id: "task" },
      said: "Verdikt always keeps the whole worktree of Add rate limiting, not only what you selected.",
    },
    {
      of: "the documents of a teammate's task",
      item: SCHEMA,
      pin: { kind: "member-documents", id: "task:task" },
      said: "Verdikt always keeps every document of Read the plan, not only what you selected.",
    },
  ] as const)(
    "says it stops keeping $of before it does",
    async ({ item, pin, said }) => {
      const other = { ...item, id: "other", name: "Beside it" };
      const { held } = open({ items: [item, other], pinned: [pin] });
      await pick(item.name);
      const stop = within(selection()).getByRole("button", {
        name: "Stop always keeping",
      });
      fireEvent.click(stop);
      const dialog = await screen.findByRole("dialog");
      expect(dialog).toHaveTextContent(said);
      expect(held.choices.pinned).toEqual([pin]);
      fireEvent.click(
        within(dialog).getByRole("button", { name: /^Stop keeping/u }),
      );
      await waitFor(() => {
        expect(held.choices.pinned).toEqual([]);
      });
      expect(screen.queryByText("Always kept")).not.toBeInTheDocument();
    },
  );

  it("says where to change what a choice of Storage keeps", async () => {
    open({ items: [{ ...SCHEMA, isKept: true }] });
    await pick("schema.csv");
    expect(
      within(selection()).getByText(
        "Always kept by an exception you made in Storage",
      ),
    ).toBeInTheDocument();
    expect(
      within(selection()).queryByRole("button", {
        name: "Stop always keeping",
      }),
    ).not.toBeInTheDocument();
  });

  it("brings back everything a link asks for, and only that kind", async () => {
    const { held } = open({
      items: [
        ...ALL,
        { ...EXPORT, kind: "archived-documents", name: "Conversations.md" },
      ],
      at: `${BROWSE}?where=server&select=all&kind=conversations`,
    });
    fireEvent.click(
      await screen.findByRole("button", { name: "Download 22 MB" }),
    );
    await waitFor(() => {
      expect(held.items.find(({ id }) => id === "export")?.where).toBe("both");
    });
  });

  it("picks a run of rows with Shift", async () => {
    open();
    await pick("node_modules");
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select schema.csv" }),
      { shiftKey: true },
    );
    expect(selection()).toHaveTextContent("3 selected");
  });
});

describe("a list of many pages", () => {
  const many = Array.from({ length: 1200 }, (_, at) =>
    storedItem({
      id: `item-${String(at)}`,
      name: `Conversation ${String(at)}`,
      bytes: 1_000_000,
    }),
  );

  it("mounts only the rows near the screen", async () => {
    open({ items: many });
    await screen.findByText("Conversation 0");
    expect(screen.getByText(/^1,200 items/)).toBeInTheDocument();
    expect(screen.getAllByRole("row").length).toBeLessThan(60);
  });

  it("says the rest could not be read, and tries again", async () => {
    let refuses = true;
    open({
      items: many,
      over: {
        items: (input) =>
          input.cursor !== null && refuses
            ? Promise.reject(new Error("broken"))
            : Promise.resolve(storedItemsPage(many, input)),
      },
    });
    await screen.findByText("Conversation 0");
    fireEvent.click(screen.getByLabelText("Select all"));
    expect(
      await within(selection()).findByText("The rest could not be read."),
    ).toBeInTheDocument();
    refuses = false;
    fireEvent.click(within(selection()).getByText("Try again"));
    expect(await screen.findByText(/^Remove 1.2 GB/)).toBeInTheDocument();
  });

  it("reads every page even when each one arrives before the screen draws", async () => {
    notifyManager.setScheduler((draw) => {
      setTimeout(draw, 20);
    });
    onTestFinished(() => {
      notifyManager.setScheduler(defaultScheduler);
    });
    open({ items: many });
    await screen.findByText("Conversation 0");
    fireEvent.click(screen.getByLabelText("Select all"));
    expect(await screen.findByText(/^Remove 1.2 GB/)).toBeInTheDocument();
  });

  it("counts everything at once, then reads the rest before it acts", async () => {
    const asked = vi.fn<(input: StoredItemsInput) => void>();
    open({
      items: many,
      over: {
        items: (input) => {
          asked(input);
          return Promise.resolve(storedItemsPage(many, input));
        },
      },
    });
    await screen.findByText("Conversation 0");
    fireEvent.click(screen.getByLabelText("Select all"));
    expect(selection()).toHaveTextContent("1,200 selected");
    expect(await screen.findByText(/^Remove 1.2 GB/)).toBeInTheDocument();
    expect(asked.mock.calls.map(([{ cursor }]) => cursor)).toEqual([
      null,
      "1:500",
      "1:1000",
    ]);
  });
});
