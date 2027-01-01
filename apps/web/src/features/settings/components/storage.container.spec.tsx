import type {
  FreeUpGroups,
  KeepRulePreview,
  Server,
  SignedOutOrganisations,
} from "@repo/sdk";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  type FakeStorage,
  fakeStorage,
  scopeSettings,
  storageChoices,
  storageOverview,
  storedItem,
} from "~/__tests__/device-storage";
import type { FakeHostOverrides } from "~/__tests__/fake-host";
import { CONNECTED_TO_NORTHWIND, NORTHWIND_ID } from "~/__tests__/server-state";
import {
  choose,
  renderStorage,
  stubStorageScreen,
} from "~/__tests__/storage-screens";
import { DAY_MS } from "~/lib/date-format";
import { notify, notifyFailure, notifySaveRefused } from "~/lib/notify";
import { COMMENTS_STILL_GO } from "~/lib/sent-kinds";

type Opened = Partial<FakeStorage> & {
  orgs?: ReturnType<typeof scopeSettings>[];
  over?: NonNullable<FakeHostOverrides["deviceStorage"]>;
  at?: string;
  link?: "reachable" | "unreachable";
};

const ACME = "0193f5a0-7c1e-7a00-8000-0000000000ac";

const LEAVES_AT = "2027-01-06T10:00:00.000Z";

const RUN_CODE = "Keep Code copies of flow runs";

const AFTER_30_DAYS = "Delete 30 days after archive";

const host = vi.hoisted(() => {
  const nothing: {
    deviceStorage: object;
    server: Server;
    signedOut: SignedOutOrganisations["organisations"];
  } = {
    signedOut: [],
    deviceStorage: {},
    server: { connections: [], shown: null },
  };
  return nothing;
});

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const { preferencesShowing } = await import("~/__tests__/server-state");
  return fakeHost({
    get deviceStorage() {
      return host.deviceStorage;
    },
    server: {
      get: () => Promise.resolve(host.server),
      listSignedOut: () => Promise.resolve({ organisations: host.signedOut }),
    },
    preference: { get: () => Promise.resolve(preferencesShowing(null)) },
    team: { board: () => Promise.resolve({ members: [], cards: [], next: 1 }) },
    repo: { list: () => Promise.resolve({ repos: [] }) },
  });
});

vi.mock("~/lib/notify", () => ({
  notify: vi.fn(),
  notifyWithAction: vi.fn(),
  notifyFailure: vi.fn(),
  notifySaveRefused: vi.fn(),
}));

function serverOf(
  orgIds: readonly string[],
  link: "reachable" | "unreachable" = "reachable",
): Server {
  return {
    connections: orgIds.flatMap((orgId) =>
      CONNECTED_TO_NORTHWIND.connections.map((northwind) => ({
        ...northwind,
        orgId,
        organisation: { name: orgId === ACME ? "Acme" : "Northwind" },
        link,
      })),
    ),
    shown: orgIds[0] ?? null,
  };
}

function open({
  orgs = [scopeSettings(NORTHWIND_ID), scopeSettings(ACME)],
  over = {},
  at,
  link,
  ...storage
}: Opened = {}) {
  const held: FakeStorage = {
    choices: storageChoices(orgs),
    overview: storageOverview({
      conversations: 107_000_000,
      "run-code": 640_000_000,
      "member-documents": 12_000_000,
      caches: 32_000_000,
    }),
    items: [],
    ...storage,
  };
  host.server = serverOf(
    orgs.map(({ scope }) => scope),
    link,
  );
  host.deviceStorage = fakeStorage(held, over);
  return { held, ...renderStorage(at) };
}

function previewOf(over: Partial<KeepRulePreview> = {}): KeepRulePreview {
  return {
    bytes: 430_000_000,
    count: 2,
    waits: true,
    leavesAt: LEAVES_AT,
    items: [storedItem({ kind: "run-code", id: "a", bytes: 430_000_000 })],
    stays: null,
    hidesSecrets: false,
    ...over,
  };
}

function runCodeOf({ choices }: FakeStorage) {
  return choices.scopes[0]?.keep["run-code"];
}

beforeEach(() => {
  host.signedOut = [];
  vi.mocked(notify).mockReset();
  vi.mocked(notifyFailure).mockReset();
  vi.mocked(notifySaveRefused).mockReset();
  return stubStorageScreen();
});

it("keeps the name of an organization once signed out of it", async () => {
  host.signedOut = [
    { orgId: ACME, name: "Acme", origin: "https://verdikt.acme.dev" },
  ];
  open();
  host.server = serverOf([NORTHWIND_ID]);

  expect(
    await screen.findByRole("radio", { name: "Acme" }),
  ).toBeInTheDocument();
  expect(screen.queryByText("Unknown organization")).not.toBeInTheDocument();
});

describe("the sizes", () => {
  it("shows the total, its limit and each family", async () => {
    open();
    const total = await screen.findByLabelText("Total");
    await within(total).findByText("791 MB");
    expect(total).toHaveTextContent("on this Mac of 20 GB");
    expect(total).toHaveTextContent("Your tasks747 MB");
    expect(total).toHaveTextContent("From teammates12 MB");
  });

  it("keeps the page usable when they cannot be read", async () => {
    open({ over: { overview: () => Promise.reject(new Error("broken")) } });
    expect(
      await screen.findByText("The sizes could not be read."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Keep Conversations")).toBeEnabled();
    expect(
      screen.getByRole("img", { name: "No size to show" }),
    ).toBeInTheDocument();
  });

  it("says which size is not known, and which is not measured yet", async () => {
    open({
      overview: storageOverview({
        "ignored-files": { size: null, isUnread: true },
        conversations: { size: null, measuredAt: null },
      }),
    });
    expect(await screen.findByText("Not known")).toBeInTheDocument();
    expect(screen.getAllByText("Not measured yet").length).toBeGreaterThan(0);
  });

  it("says it is measuring while some sizes are missing, in the place of their age", async () => {
    open({
      overview: {
        ...storageOverview({
          "ignored-files": { size: null, measuredAt: null },
          conversations: 107_000_000,
        }),
        isMeasuring: true,
      },
    });
    const total = await screen.findByLabelText("Total");
    await within(total).findByText(/Measuring…/u);
    expect(total).toHaveTextContent("107 MB on this Mac of 20 GB · Measuring…");
  });

  it("shows the last measure at once, with its age, while it measures again", async () => {
    const measuredAt = new Date(Date.now() - 200 * 60_000).toISOString();
    open({
      overview: {
        ...storageOverview({
          conversations: {
            size: { bytes: 107_000_000, count: 1, byScope: [] },
            measuredAt,
          },
        }),
        isMeasuring: true,
      },
    });
    const total = await screen.findByLabelText("Total");
    await within(total).findByText(/Measured 3h ago/u);
    expect(total).toHaveTextContent("107 MB on this Mac");
    expect(total).not.toHaveTextContent("Measuring");
  });

  it.each([
    [false, "The next clean-up removes what can come back."],
    [true, /^What is left is in use or yours to decide/],
  ])(
    "warns once the limit is passed, stuck or not (%s)",
    async (isLimitStuck, said) => {
      open({
        choices: storageChoices([], { maxBytes: 500_000_000 }),
        overview: {
          ...storageOverview({ conversations: 791_000_000 }),
          isLimitStuck,
        },
        orgs: [],
      });
      expect(
        await screen.findByText("Verdikt uses 791 MB of the 500 MB you allow"),
      ).toBeInTheDocument();
      expect(screen.getByText(said)).not.toHaveClass("hidden");
    },
  );

  it.each([
    [true, "Teammates' documents still open, but are not kept."],
    [false, "Once it is reached, teammates' documents are no longer kept."],
  ])(
    "says what stopping means once the limit is reached (%s)",
    async (isLimitReached, said) => {
      open({
        choices: storageChoices([], {
          maxBytes: 791_000_000,
          atLimit: "stop",
        }),
        overview: {
          ...storageOverview({ conversations: 791_000_000 }),
          isLimitReached,
        },
        orgs: [],
      });
      expect(
        await screen.findByText(said, { exact: false }),
      ).toBeInTheDocument();
    },
  );

  it.each([
    ["nothing", [], true],
    ["something", [{ id: "caches", bytes: 9_000_000, count: 1 }], false],
  ] as const)(
    "offers to clear the caches only when some can go: %s",
    async (_left, groups, isDisabled) => {
      open({
        over: { freeUpGroups: () => Promise.resolve({ groups: [...groups] }) },
      });
      const clear = await screen.findByRole("button", {
        name: "Clear the caches",
      });
      await waitFor(() => {
        expect(clear.matches(":disabled")).toBe(isDisabled);
      });
    },
  );
});

describe("the scopes", () => {
  it("has none, and sends nothing, without an organization", async () => {
    open({ orgs: [] });
    await screen.findByRole("heading", { name: "Your tasks" });
    expect(
      screen.queryByRole("radio", { name: "Default" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /^Sent to/ }),
    ).not.toBeInTheDocument();
  });

  it("opens the one the link names", async () => {
    open({ at: `/settings/storage?scope=${ACME}` });
    expect(
      await screen.findByRole("heading", { name: "Sent to Acme" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Acme" })).toBeChecked();
  });

  it("falls back to the default for a scope this device no longer has", async () => {
    open({ at: "/settings/storage?scope=gone" });
    expect(await screen.findByRole("radio", { name: "Default" })).toBeChecked();
  });

  it("goes to another one", async () => {
    const { search } = open();
    fireEvent.click(
      await screen.findByRole("radio", { name: "Personal tasks" }),
    );
    expect(
      await screen.findByText(/Tasks of no organization/),
    ).toBeInTheDocument();
    expect(search()).toMatchObject({ scope: "personal" });
    expect(
      screen.queryByRole("heading", { name: /^Sent to/ }),
    ).not.toBeInTheDocument();
  });
});

describe("how long a kind is kept", () => {
  it("asks before it deletes, and applies once confirmed", async () => {
    const { held } = open({
      over: { previewRule: () => Promise.resolve(previewOf()) },
    });
    await choose(RUN_CODE, AFTER_30_DAYS);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("430 MB");
    expect(dialog).toHaveTextContent("Gone for good");
    expect(runCodeOf(held)).toBeNull();
    fireEvent.click(
      within(dialog).getByRole("button", { name: /Remove and apply/ }),
    );
    await waitFor(() => {
      expect(runCodeOf(held)).toBe(30);
    });
    expect(notify).not.toHaveBeenCalled();
  });

  it("says that what comes back leaves now while the rest waits", async () => {
    const back = storedItem({ kind: "run-code", id: "b", leavesAt: null });
    const gone = storedItem({ kind: "run-code", id: "a", leavesAt: LEAVES_AT });
    open({
      over: {
        previewRule: () => Promise.resolve(previewOf({ items: [back, gone] })),
      },
    });
    await choose(RUN_CODE, AFTER_30_DAYS);
    expect(await screen.findByRole("dialog")).toHaveTextContent(
      /What can come back leaves now\. The rest is not removed before/,
    );
  });

  it("changes nothing when the dialog is closed", async () => {
    const { held } = open({
      over: { previewRule: () => Promise.resolve(previewOf()) },
    });
    await choose(RUN_CODE, AFTER_30_DAYS);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /Cancel/ }));
    await waitFor(() => {
      expect(screen.getByLabelText(RUN_CODE)).toHaveTextContent("Forever");
    });
    expect(runCodeOf(held)).toBeNull();
  });

  it("forgets a preview the user went past", async () => {
    const first = Promise.withResolvers<KeepRulePreview>();
    const { held } = open({
      choices: storageChoices([], {
        scopes: [
          scopeSettings("default", {
            keep: { ...scopeSettings("default").keep, "run-code": 90 },
          }),
          scopeSettings("personal"),
        ],
      }),
      orgs: [],
      over: { previewRule: () => first.promise },
    });
    await choose(RUN_CODE, AFTER_30_DAYS);
    await choose(RUN_CODE, "Forever");
    await waitFor(() => {
      expect(runCodeOf(held)).toBeNull();
    });
    first.resolve(previewOf({ bytes: 0, count: 0, items: [] }));
    await first.promise;
    await waitFor(() => {
      expect(screen.getByLabelText(RUN_CODE)).toHaveTextContent("Forever");
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(runCodeOf(held)).toBeNull();
  });

  it("asks before a reset that keeps less than the choices it drops", async () => {
    const asked = vi.fn();
    const own = scopeSettings(NORTHWIND_ID, { chosenKeep: ["run-code"] });
    const { held } = open({
      choices: storageChoices([own], {
        scopes: [
          scopeSettings("default", {
            keep: { ...own.keep, "run-code": 30 },
          }),
          own,
          scopeSettings("personal"),
        ],
      }),
      orgs: [own],
      at: `/settings/storage?scope=${NORTHWIND_ID}`,
      over: {
        previewRule: (input) => {
          asked(input);
          return Promise.resolve(previewOf());
        },
      },
    });
    fireEvent.click(await screen.findByText("Reset 1 choice"));
    const dialog = await screen.findByRole("dialog", {
      name: "Use your default for Northwind?",
    });
    expect(asked).toHaveBeenCalledWith({
      scope: NORTHWIND_ID,
      keep: { "run-code": 30 },
    });
    expect(held.choices.scopes[1]?.chosenKeep).toEqual(["run-code"]);
    fireEvent.click(
      within(dialog).getByRole("button", { name: /Remove and reset/ }),
    );
    await waitFor(() => {
      expect(held.choices.scopes[1]?.chosenKeep).toEqual([]);
    });
  });

  it("shows a reset under way until the device says what it removes", async () => {
    const answer = Promise.withResolvers<KeepRulePreview>();
    const asked = vi.fn();
    const own = scopeSettings(NORTHWIND_ID, { chosenKeep: ["run-code"] });
    open({
      choices: storageChoices([own], {
        scopes: [
          scopeSettings("default", { keep: { ...own.keep, "run-code": 30 } }),
          own,
          scopeSettings("personal"),
        ],
      }),
      orgs: [own],
      at: `/settings/storage?scope=${NORTHWIND_ID}`,
      over: {
        previewRule: (input) => {
          asked(input);
          return answer.promise;
        },
      },
    });
    const reset = await screen.findByRole("button", { name: "Reset 1 choice" });
    expect(reset).not.toHaveAttribute("aria-busy");

    fireEvent.click(reset);
    await waitFor(() => {
      expect(reset).toHaveAttribute("aria-busy", "true");
    });
    fireEvent.click(reset);
    answer.resolve(previewOf());

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(reset).not.toHaveAttribute("aria-busy");
    expect(asked).toHaveBeenCalledOnce();
  });

  it("says when what is about to leave could not be read", async () => {
    open({
      over: { pendingRemovals: () => Promise.reject(new Error("broken")) },
    });
    expect(
      await screen.findByText("What is about to leave could not be read."),
    ).toBeInTheDocument();
  });

  it("applies at once when nothing leaves", async () => {
    const { held } = open({
      over: {
        previewRule: () =>
          Promise.resolve(previewOf({ bytes: 0, count: 0, items: [] })),
      },
    });
    await choose(RUN_CODE, AFTER_30_DAYS);
    await waitFor(() => {
      expect(runCodeOf(held)).toBe(30);
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("goes back to what it was when the preview is not available yet", async () => {
    const { held } = open({
      over: { previewRule: () => Promise.reject(new Error("not yet")) },
    });
    await choose(RUN_CODE, AFTER_30_DAYS);
    await waitFor(() => {
      expect(notifyFailure).toHaveBeenCalled();
    });
    expect(screen.getByLabelText(RUN_CODE)).toHaveTextContent("Forever");
    expect(runCodeOf(held)).toBeNull();
  });

  it("sends the rest of each conversation too when the move asks for it", async () => {
    const { held } = open({
      orgs: [
        scopeSettings(NORTHWIND_ID, { isServerKeepsUnread: true }),
        scopeSettings(ACME),
      ],
      at: `/settings/storage?scope=${NORTHWIND_ID}`,
      over: {
        previewRule: () =>
          Promise.resolve(
            previewOf({
              stays: [{ reason: "not-sent", bytes: 6_000_000, count: 1 }],
            }),
          ),
      },
    });
    await choose("Keep Conversations", "Move once archived");
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Stay here for now");
    fireEvent.click(within(dialog).getByRole("button", { name: /^Move/ }));
    await waitFor(() => {
      const northwind = held.choices.scopes.find(
        ({ scope }) => scope === NORTHWIND_ID,
      );
      expect(northwind?.keep.conversations).toBe(0);
      expect(northwind?.sends).toContainEqual(
        expect.objectContaining({ kind: "side", sends: true }),
      );
    });
  });

  it("undoes a deletion that still waits", async () => {
    const removal = {
      id: "r1",
      kind: "run-code" as const,
      scope: "default",
      bytes: 430_000_000,
      count: 2,
      askedAt: LEAVES_AT,
      leavesAt: LEAVES_AT,
      runningLeftMs: null,
    };
    let removals = [removal];
    const undone = vi.fn();
    open({
      over: {
        pendingRemovals: () => Promise.resolve({ removals }),
        undoRemoval: (input) => {
          undone(input);
          removals = [];
          return Promise.resolve(null);
        },
      },
    });
    expect(await screen.findByText(/^Deletes 430 MB on/)).toBeInTheDocument();
    const undo = screen.getByLabelText(/^Undo the deletion/);
    undo.focus();
    fireEvent.click(undo);
    await waitFor(() => {
      expect(screen.queryByText(/^Deletes 430 MB on/)).not.toBeInTheDocument();
    });
    expect(
      screen.getByRole("combobox", { name: "Keep Code copies of flow runs" }),
    ).toHaveFocus();
    expect(undone).toHaveBeenCalledWith({ removalId: "r1" });
  });
});

describe("what is sent", () => {
  it("shows a change at once, and takes it back when it is refused", async () => {
    const answer = Promise.withResolvers<null>();
    open({
      over: {
        changeChoices: () => answer.promise,
      },
    });
    const documents = await screen.findByLabelText("Documents");
    fireEvent.click(documents);
    await waitFor(() => {
      expect(documents).not.toBeChecked();
    });
    answer.reject(new Error("refused"));
    await waitFor(() => {
      expect(documents).toBeChecked();
    });
    expect(notifySaveRefused).toHaveBeenCalled();
  });

  it("says a comment still goes with the passage it quotes, wherever documents are held", async () => {
    open({
      orgs: [scopeSettings(NORTHWIND_ID, { rules: { documents: "never" } })],
      at: `/settings/storage?scope=${NORTHWIND_ID}`,
      choices: storageChoices(
        [scopeSettings(NORTHWIND_ID, { rules: { documents: "never" } })],
        {
          customRules: [
            {
              id: "r1",
              pattern: "*.private.md",
              scope: NORTHWIND_ID,
              action: { type: "never-send" },
            },
          ],
        },
      ),
    });
    await screen.findByRole("heading", { name: "Sent to Northwind" });
    expect(
      screen.getByText(`Every member can read them. ${COMMENTS_STILL_GO}`),
    ).toBeInTheDocument();
    expect(
      screen.getByText(`Never sent. ${COMMENTS_STILL_GO}`),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Edit the rule for *.private.md" }),
    );
    expect(
      await screen.findByText(
        `The documents of a task that match stay on this Mac. What was already sent stays. ${COMMENTS_STILL_GO}`,
      ),
    ).toBeInTheDocument();
  });

  it("says it by default too, once documents are not sent", async () => {
    open();
    fireEvent.click(await screen.findByLabelText("Documents"));

    expect(
      await screen.findByText(COMMENTS_STILL_GO, { exact: false }),
    ).toBeInTheDocument();
  });

  it("says nothing of comments while documents are sent", async () => {
    open({ at: `/settings/storage?scope=${NORTHWIND_ID}` });
    await screen.findByRole("heading", { name: "Sent to Northwind" });

    expect(
      screen.queryByText(COMMENTS_STILL_GO, { exact: false }),
    ).not.toBeInTheDocument();
  });

  it("says the rules are not read yet, never that the organization requires what is not sent", async () => {
    const unread = scopeSettings(NORTHWIND_ID, {
      rules: { documents: "required" },
    });
    open({
      orgs: [
        {
          ...unread,
          sends: unread.sends.map((answer) => ({
            ...answer,
            sends: false,
            decidedBy: "unreadable",
          })),
        },
      ],
      at: `/settings/storage?scope=${NORTHWIND_ID}`,
    });
    await screen.findByRole("heading", { name: "Sent to Northwind" });

    expect(screen.getAllByText("Rules not read yet")).toHaveLength(7);
    expect(screen.queryByText("Required by Northwind")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Costs")).not.toBeInTheDocument();
    expect(screen.queryByText("Needs Conversations.")).not.toBeInTheDocument();
  });

  it("offers no choice where the organization decides", async () => {
    open({
      orgs: [
        scopeSettings(NORTHWIND_ID, {
          rules: { documents: "required", load: "never" },
        }),
      ],
      at: `/settings/storage?scope=${NORTHWIND_ID}`,
    });
    await screen.findByRole("heading", { name: "Sent to Northwind" });
    expect(screen.getByText("Required by Northwind")).toBeInTheDocument();
    expect(screen.getByText("Not accepted by Northwind")).toBeInTheDocument();
    expect(screen.queryByLabelText("Documents")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Costs")).toBeEnabled();
  });

  it.each([
    [
      { count: 3, bytes: 120_000_000 },
      "120 MB wait: Northwind's server is full",
    ],
    [{ count: 1, bytes: null }, "1 item waits: Northwind's server is full"],
    [null, "What is new waits on this Mac: Northwind's server is full"],
  ])("says what waits for room on the server: %j", async (held, said) => {
    open({
      over: {
        sendRules: ({ orgId }) =>
          Promise.resolve({
            rules:
              orgId === NORTHWIND_ID
                ? [
                    {
                      kind: "documents",
                      rule: "choice",
                      canRequire: true,
                      isFull: true,
                      held,
                    },
                  ]
                : [],
            revision: 1,
            isOffered: true,
          }),
      },
    });
    expect(await screen.findByText(said)).toBeInTheDocument();
    fireEvent.click(screen.getByText("Acme"));
    expect(await screen.findByText("Sent to Acme")).toBeInTheDocument();
    expect(screen.queryByText(said)).not.toBeInTheDocument();
  });

  it("says the server is too old to hold rules", async () => {
    open({
      at: `/settings/storage?scope=${NORTHWIND_ID}`,
      over: {
        sendRules: () =>
          Promise.resolve({ rules: [], revision: 0, isOffered: false }),
      },
    });
    expect(
      await screen.findByText(/The server of Northwind is too old/),
    ).toBeInTheDocument();
  });

  it("says the server cannot be reached, and keeps the choices open", async () => {
    open({
      at: `/settings/storage?scope=${NORTHWIND_ID}`,
      link: "unreachable",
    });
    expect(
      await screen.findByText(/Northwind cannot be reached now/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Documents")).toBeEnabled();
  });
});

function removalRule(pattern: string, scope: string) {
  return {
    id: `${pattern}-${scope}`,
    pattern,
    scope,
    action: { type: "remove", unusedDays: 7 } as const,
  };
}

describe("your own rules", () => {
  it("adds one after it shows what matches", async () => {
    const changed = vi.fn();
    open({
      over: {
        changeChoices: ({ change }) => {
          changed(change);
          return Promise.resolve(null);
        },
        previewCustomRules: () =>
          Promise.resolve({
            previews: [
              {
                pattern: "dist",
                scope: "all",
                bytes: 2_200_000_000,
                count: 1,
                notIgnored: 0,
                matches: [
                  {
                    path: "apps/web/dist",
                    taskId: "T1",
                    taskTitle: "Port the notes app",
                    bytes: 2_200_000_000,
                    isInUse: false,
                    leavesAt: "2020-01-01T00:00:00.000Z",
                  },
                  {
                    path: "docs/dist",
                    taskId: "T2",
                    taskTitle: "Write the guide",
                    bytes: 1000,
                    isInUse: true,
                    leavesAt: null,
                  },
                  {
                    path: "site/dist",
                    taskId: "T3",
                    taskTitle: "Build the site",
                    bytes: 1000,
                    isInUse: false,
                    leavesAt: null,
                  },
                  {
                    path: "api/dist",
                    taskId: "T4",
                    taskTitle: "Add the api",
                    bytes: 1000,
                    isInUse: false,
                    leavesAt: new Date(Date.now() + 2.5 * DAY_MS).toISOString(),
                  },
                ],
              },
            ],
          }),
      },
    });
    fireEvent.click(await screen.findByText("Add a rule…"));
    const dialog = await screen.findByRole("dialog");
    const add = within(dialog).getByRole("button", { name: /^Add rule/ });
    expect(add).toBeDisabled();
    fireEvent.change(
      within(dialog).getByRole("textbox", { name: "Name or pattern" }),
      { target: { value: "dist" } },
    );
    expect(
      await within(dialog).findByText("apps/web/dist"),
    ).toBeInTheDocument();
    for (const said of [
      "Port the notes app. Leaves now.",
      "Write the guide. Stays, its task is on.",
      "Build the site. Stays, you always keep it.",
      "Add the api. Leaves after 3 more days without use.",
    ]) {
      expect(dialog).toHaveTextContent(said);
    }
    fireEvent.click(add);
    await waitFor(() => {
      expect(changed).toHaveBeenCalledWith(
        expect.objectContaining({
          type: "save-rule",
          rule: expect.objectContaining({
            id: null,
            pattern: "dist",
            action: { type: "remove", unusedDays: 7 },
          }) as unknown,
        }),
      );
    });
    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith("DEVICE_STORAGE.RULE_REMOVES", {
        device: "this Mac",
      });
    });
  });

  it("says what each rule matches, from one read of them all", async () => {
    const read = vi.fn();
    open({
      choices: {
        ...storageChoices([scopeSettings(NORTHWIND_ID), scopeSettings(ACME)]),
        customRules: [
          removalRule("dist", "all"),
          removalRule("target", ACME),
          removalRule("build", "all"),
          { ...removalRule("*.log", "all"), action: { type: "never-send" } },
        ],
      },
      over: {
        previewCustomRules: ({ rules }) => {
          read(rules.map(({ pattern }) => pattern));
          return Promise.resolve({
            previews: rules.map(({ pattern, scope }) => ({
              pattern,
              scope,
              bytes: pattern === "dist" ? 2_000_000 : 0,
              count: 1,
              matches: [],
              notIgnored: 0,
            })),
          });
        },
      },
    });

    expect(await screen.findByText(/2 MB matches now/)).toBeInTheDocument();
    expect(screen.getAllByText(/Nothing matches now/)).toHaveLength(2);
    expect(read.mock.calls).toEqual([[["dist", "target", "build"]]]);
  });

  it("waits for what a removal matches before it can be added", async () => {
    open({
      over: { previewCustomRules: () => Promise.reject(new Error("broken")) },
    });
    fireEvent.click(await screen.findByText("Add a rule…"));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(
      within(dialog).getByRole("textbox", { name: "Name or pattern" }),
      { target: { value: "dist" } },
    );
    expect(
      await within(dialog).findByText(
        "What this rule matches could not be read.",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /^Add rule/ }),
    ).toBeDisabled();
  });

  it("refuses what Verdikt never touches", async () => {
    open();
    fireEvent.click(await screen.findByText("Add a rule…"));
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(
      within(dialog).getByRole("textbox", { name: "Name or pattern" }),
      { target: { value: ".git" } },
    );
    expect(
      await within(dialog).findByText(
        "Verdikt never touches .git or .verdikt.",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /^Add rule/ }),
    ).toBeDisabled();
  });
});

describe("free up space", () => {
  it("frees only what stays ticked, and says how much", async () => {
    const freed = vi.fn();
    const read = vi.fn(() =>
      Promise.resolve<FreeUpGroups>({
        groups: [
          { id: "caches", bytes: 32_000_000, count: 1 },
          { id: "backups", bytes: 72_000_000, count: 2 },
        ],
      }),
    );
    open({
      over: {
        freeUpGroups: read,
        freeUp: (input) => {
          freed(input);
          return Promise.resolve({ bytes: 32_000_000, count: 1 });
        },
      },
    });
    fireEvent.click(await screen.findByText("Free up 104 MB…"));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("The others are gone for good.");
    fireEvent.click(
      within(dialog).getByRole("checkbox", { name: /Older database backups/ }),
    );
    const confirm = within(dialog).getByRole("button", {
      name: /^Free up 32 MB/,
    });
    await waitFor(() => {
      expect(confirm).toBeEnabled();
    });
    expect(read.mock.calls.length).toBeGreaterThan(1);
    fireEvent.click(confirm);
    await waitFor(() => {
      expect(notify).toHaveBeenCalledWith("DEVICE_STORAGE.FREED", {
        size: "32 MB",
      });
    });
    expect(freed).toHaveBeenCalledWith({ groups: ["caches"] });
  });

  it("frees nothing while what can go is not read again", async () => {
    let reads = 0;
    open({
      over: {
        freeUpGroups: () => {
          reads += 1;
          return reads === 1
            ? Promise.resolve({
                groups: [{ id: "backups", bytes: 72_000_000, count: 2 }],
              })
            : new Promise(() => undefined);
        },
      },
    });
    fireEvent.click(await screen.findByText("Free up 72 MB…"));
    const dialog = await screen.findByRole("dialog");
    expect(
      within(dialog).getByRole("button", { name: /^Free up 72 MB/ }),
    ).toBeDisabled();
  });
});

describe("the choices", () => {
  it("says they could not be loaded, and tries again", async () => {
    let attempts = 0;
    open({
      over: {
        choices: () => {
          attempts += 1;
          return attempts === 1
            ? Promise.reject(new Error("broken"))
            : Promise.resolve(storageChoices());
        },
      },
    });
    fireEvent.click(await screen.findByText("Try again"));
    expect(
      await screen.findByRole("heading", { name: "Your tasks" }),
    ).toBeInTheDocument();
  });

  it("offers to reset them when they are unreadable", async () => {
    const changed = vi.fn();
    open({
      choices: storageChoices([], { isReadable: false }),
      orgs: [],
      over: {
        changeChoices: ({ change }) => {
          changed(change);
          return Promise.resolve(null);
        },
      },
    });
    fireEvent.click(await screen.findByText("Reset the default settings"));
    await waitFor(() => {
      expect(changed).toHaveBeenCalledWith({ type: "reset", scope: "default" });
    });
  });
});
