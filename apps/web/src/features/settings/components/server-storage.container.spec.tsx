import { ORPCError } from "@orpc/client";
import type {
  InsightsStorage,
  InsightsStorageLimitsInput,
  InsightsStoragePolicies,
  InsightsStoragePolicyInput,
  InsightsStoredKind,
  OrganisationSendRules,
  SendKind,
  SendRule,
} from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { NORTHWIND_ID, preferencesShowing } from "~/__tests__/server-state";
import { TooltipProvider } from "~/components/ui/tooltip";
import { ServerStorageContainer } from "~/features/settings/server-storage.container";
import { orpc } from "~/lib/host";

type Answer<Input = unknown> = (input: Input) => Promise<unknown>;

const host = vi.hoisted(() => ({
  server: vi.fn<Answer>(),
  preferences: vi.fn<Answer>(),
  setPreference: vi.fn<Answer>(),
  sendRules: vi.fn<Answer>(),
  setSendRule: vi.fn<Answer>(),
  storage: vi.fn<Answer>(),
  policies: vi.fn<Answer>(),
  preview: vi.fn<Answer<InsightsStorageLimitsInput>>(),
  setPolicy: vi.fn<Answer<InsightsStoragePolicyInput>>(),
  undo: vi.fn<Answer>(),
  previewLimit: vi.fn<Answer>(),
  setLimit: vi.fn<Answer>(),
  notify: vi.fn(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    server: { get: host.server as never },
    preference: {
      get: host.preferences as never,
      set: host.setPreference as never,
    },
    deviceStorage: {
      sendRules: host.sendRules as never,
      setSendRule: host.setSendRule as never,
    },
    insights: {
      storage: host.storage as never,
      storagePolicies: host.policies as never,
      previewStoragePolicy: host.preview as never,
      setStoragePolicy: host.setPolicy as never,
      undoStoragePolicy: host.undo as never,
      previewStorageLimit: host.previewLimit as never,
      setStorageLimit: host.setLimit as never,
    },
  });
});

vi.mock("~/lib/notify", async (original) => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    ...(await original<object>()),
    notify: host.notify,
    notifyFailure: failureNoticeOn(host.notify),
  };
});

const ADMIN = {
  orgId: NORTHWIND_ID,
  organisation: { name: "Northwind" },
  server: {
    origin: "https://verdikt.northwind.dev",
    host: "verdikt.northwind.dev",
  },
  account: { email: "alex@northwind.dev", role: "admin", name: "Alex Martin" },
  link: "reachable",
  incompatibility: null,
  copiesConversations: true,
  deletesConversations: true,
  membersReadInsights: true,
};

const MEMBER = { ...ADMIN, account: { ...ADMIN.account, role: "member" } };

const RULES = {
  keep: true,
  maxAgeDays: null,
  afterArchiveDays: null,
  maxBytes: null,
  whenFull: "delete",
} as const;

const GB = 1_000_000_000;

const DEFAULTS: Record<SendKind, SendRule> = {
  documents: "required",
  costs: "required",
  conversations: "required",
  side: "choice",
  usage: "required",
  frictions: "required",
  load: "choice",
};

const POLICIES: InsightsStoragePolicies = {
  kinds: [
    {
      kind: "conversations",
      ...RULES,
      maxAgeDays: 90,
      maxBytes: 20 * GB,
      pending: { effectiveAt: "2027-01-05T09:00:00.000Z", replaces: RULES },
    },
    { kind: "documents", ...RULES, keep: false, pending: null },
  ],
  limit: { maxBytes: 80 * GB, pending: null },
  heldUntil: null,
};

const KEPT_90_DAYS = {
  orgId: NORTHWIND_ID,
  kind: "conversations",
  ...RULES,
  maxAgeDays: 90,
};

const DELETES_SOME = {
  bytes: 1.4 * GB,
  count: 9,
  heldBytes: 240_000_000,
  effectiveAt: "2027-01-06T09:00:00.000Z",
  revision: 1,
};

const DELETES_NOTHING = {
  bytes: 0,
  count: 0,
  heldBytes: 0,
  effectiveAt: null,
  revision: 1,
};

function kindOf(
  kind: string,
  over: Partial<InsightsStoredKind> = {},
): InsightsStoredKind {
  return {
    kind,
    bytes: 2_000_000,
    count: 3,
    percent: null,
    runningOut: false,
    heldBytes: 0,
    canStop: kind !== "replaced-documents",
    pending: null,
    policy: { ...RULES, revision: 1 },
    ...over,
  };
}

function storageWith(
  conversations: Partial<InsightsStoredKind> = {},
  over: Partial<InsightsStorage> = {},
): InsightsStorage {
  return {
    total: 19.4 * GB,
    disk: null,
    perMonth: null,
    curve: [],
    kinds: [
      kindOf("load"),
      kindOf("conversations", {
        bytes: 14.2 * GB,
        ...conversations,
      }),
      kindOf("replaced-documents"),
      kindOf("documents"),
    ],
    fixedKinds: [{ kind: "costs", bytes: 35_000_000, count: 1 }],
    limit: {
      maxBytes: null,
      percent: null,
      runningOut: false,
      revision: 5,
      pending: null,
    },
    heldUntil: null,
    ...over,
  };
}

function kept(
  rules: Partial<InsightsStoredKind["policy"]>,
): InsightsStoredKind["policy"] {
  return { ...RULES, revision: 1, ...rules };
}

function sendRules(over: Partial<OrganisationSendRules> = {}) {
  return {
    rules: (Object.keys(DEFAULTS) as SendKind[]).map((kind) => ({
      kind,
      rule: DEFAULTS[kind],
      canRequire: kind !== "load",
      isFull: false,
      held: null,
    })),
    revision: 7,
    isOffered: true,
    ...over,
  } satisfies OrganisationSendRules;
}

function refusal(code: string) {
  return new ORPCError(code, { defined: true, status: 409, message: code });
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
  Object.values(host).forEach((answer) => {
    answer.mockReset();
  });
  host.server.mockResolvedValue({ connections: [ADMIN] });
  host.preferences.mockResolvedValue(preferencesShowing(NORTHWIND_ID));
  host.setPreference.mockResolvedValue(null);
  host.sendRules.mockResolvedValue(sendRules());
  host.setSendRule.mockResolvedValue({ revision: 8 });
  host.storage.mockResolvedValue(storageWith());
  host.policies.mockResolvedValue(POLICIES);
  host.preview.mockResolvedValue(DELETES_NOTHING);
  host.setPolicy.mockResolvedValue({ revision: 2 });
  host.undo.mockResolvedValue({ revision: 3 });
  host.previewLimit.mockResolvedValue({ bytes: 0, effectiveAt: null });
  host.setLimit.mockResolvedValue({ revision: 6 });
});

function open() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const root = createRootRoute({ component: () => <Outlet /> });
  const page = createRoute({
    getParentRoute: () => root,
    path: "/settings/server-storage",
    component: ServerStorageContainer,
  });
  const others = ["/insights", "/settings/organization"].map((path) =>
    createRoute({
      getParentRoute: () => root,
      path,
      component: () => <p>{`At ${path}`}</p>,
    }),
  );
  const router = createRouter({
    routeTree: root.addChildren([page, ...others]),
    history: createMemoryHistory({
      initialEntries: ["/settings/server-storage"],
    }),
  });
  render(
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router as never} />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  return { queryClient, router };
}

async function choose(name: string, option: string): Promise<void> {
  const user = userEvent.setup({ delay: null, pointerEventsCheck: 0 });
  (await screen.findByLabelText(name)).focus();
  await user.keyboard("{Enter}");
  await user.click(await screen.findByRole("option", { name: option }));
}

function rule(kind: string, name: string): HTMLElement {
  return within(screen.getByRole("radiogroup", { name: kind })).getByRole(
    "radio",
    { name },
  );
}

function rowOf(name: string): Promise<HTMLElement> {
  return screen.findByRole("row", { name: new RegExp(`^${name}`, "u") });
}

async function shownRows(): Promise<(string | null)[][]> {
  const table = await screen.findByRole("table", {
    name: "What the server keeps",
  });
  return within(table)
    .getAllByRole("row")
    .map((row) =>
      [...row.querySelectorAll("th, td")].map((cell) => cell.textContent),
    );
}

it("shows what members send, each with its rule, and never requires the load", async () => {
  open();

  expect(
    await screen.findByRole("radiogroup", { name: "Documents" }),
  ).toBeInTheDocument();
  expect(rule("Documents", "Required")).toBeChecked();
  expect(rule("The rest of a conversation", "Member decides")).toBeChecked();
  const load = screen.getByRole("radiogroup", { name: "Load of the computer" });
  expect(
    within(load)
      .getAllByRole("radio")
      .map((radio) => radio.textContent),
  ).toEqual(["Member decides", "Not accepted"]);
  expect(
    screen.getByText(
      "Admins see everyone's. Always their choice: it cannot be required.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByText("Always")).toBeInTheDocument();
});

it("asks before it requires a kind, then requires it on the revision it read", async () => {
  open();
  await screen.findByRole("radiogroup", { name: "Documents" });
  await userEvent.click(rule("The rest of a conversation", "Required"));

  const dialog = await screen.findByRole("dialog", {
    name: "Require the rest of a conversation?",
  });
  expect(dialog).toHaveTextContent(
    "Every member's app starts sending it now, without a choice. What members already have is sent too.",
  );
  expect(host.setSendRule).not.toHaveBeenCalled();
  await userEvent.click(
    within(dialog).getByRole("button", { name: /^Require/ }),
  );

  await waitFor(() => {
    expect(host.setSendRule).toHaveBeenCalledExactlyOnceWith({
      orgId: NORTHWIND_ID,
      kind: "side",
      rule: "required",
      revision: 7,
    });
  });
  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("SERVER_STORAGE.NOW_REQUIRED", {
      name: "The rest of a conversation",
    });
  });
});

it("says of the documents what requiring them does not send", async () => {
  host.sendRules.mockResolvedValue(
    sendRules({
      rules: [
        {
          kind: "documents",
          rule: "choice",
          canRequire: true,
          isFull: false,
          held: null,
        },
      ],
    }),
  );
  open();
  await screen.findByRole("radiogroup", { name: "Documents" });

  await userEvent.click(rule("Documents", "Required"));

  expect(
    await screen.findByRole("dialog", { name: "Require documents?" }),
  ).toHaveTextContent(
    "What members already have is sent too, except the documents of archived tasks that were never sent.",
  );
});

it("says that no conversation is sent to a server that keeps none", async () => {
  host.server.mockResolvedValue({
    connections: [{ ...ADMIN, copiesConversations: false }],
  });
  open();

  expect(
    await screen.findByRole("radiogroup", { name: "Documents" }),
  ).toBeInTheDocument();
  expect(
    screen.getAllByText("This server keeps no conversations."),
  ).toHaveLength(2);
  expect(
    screen.queryByRole("radiogroup", { name: "Conversations" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("radiogroup", { name: "The rest of a conversation" }),
  ).not.toBeInTheDocument();
});

it.each([
  { who: "an admin", connection: ADMIN },
  { who: "a member", connection: MEMBER },
])(
  "shows $who what the server keeps while what is sent is still read",
  async ({ connection }) => {
    host.server.mockResolvedValue({ connections: [connection] });
    host.sendRules.mockReturnValue(new Promise(() => undefined));
    open();

    expect(
      await screen.findByRole("table", { name: "What the server keeps" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("radiogroup", { name: "Documents" }),
    ).not.toBeInTheDocument();
  },
);

it("requires nothing when the admin cancels", async () => {
  open();
  await screen.findByRole("radiogroup", { name: "Documents" });
  await userEvent.click(rule("The rest of a conversation", "Required"));

  await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));

  expect(rule("The rest of a conversation", "Member decides")).toBeChecked();
  expect(host.setSendRule).not.toHaveBeenCalled();
});

it("sets the next rule over the revision the server gave, whatever it is", async () => {
  host.setSendRule.mockResolvedValue({ revision: 12 });
  host.sendRules.mockResolvedValueOnce(sendRules());
  host.sendRules.mockReturnValue(new Promise(() => undefined));
  open();
  await screen.findByRole("radiogroup", { name: "Documents" });

  await userEvent.click(rule("Costs", "Not accepted"));
  await userEvent.click(rule("Documents", "Not accepted"));

  await waitFor(() => {
    expect(host.setSendRule).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: "documents", revision: 12 }),
    );
  });
});

it.each([
  { who: "an admin", connection: ADMIN },
  { who: "a member", connection: MEMBER },
])(
  "says to $who until when a restored server deletes nothing",
  async ({ connection }) => {
    vi.setSystemTime("2026-12-30T09:00:00.000Z");
    const heldUntil = "2027-01-06T09:00:00.000Z";
    host.server.mockResolvedValue({ connections: [connection] });
    host.storage.mockResolvedValue(storageWith({}, { heldUntil }));
    host.policies.mockResolvedValue({ ...POLICIES, heldUntil });
    open();

    expect(
      await screen.findByText(
        "Nothing is deleted until 6 January: this server was restored.",
      ),
    ).toBeInTheDocument();
    vi.useRealTimers();
  },
);

it("refuses a kind at once, before the server answers", async () => {
  host.setSendRule.mockReturnValue(new Promise(() => undefined));
  open();
  await screen.findByRole("radiogroup", { name: "Documents" });

  await userEvent.click(rule("Costs", "Not accepted"));

  await waitFor(() => {
    expect(rule("Costs", "Not accepted")).toBeChecked();
  });
});

it("puts a rule back and says so when someone changed the rules meanwhile", async () => {
  host.setSendRule.mockRejectedValue(refusal("SENDING.RULE_CHANGED"));
  open();
  await screen.findByRole("radiogroup", { name: "Documents" });

  await userEvent.click(rule("Costs", "Member decides"));

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("SENDING.RULE_CHANGED");
  });
  await waitFor(() => {
    expect(rule("Costs", "Required")).toBeChecked();
  });
});

it("says of a kind that the server is full", async () => {
  const { rules } = sendRules();
  host.sendRules.mockResolvedValue(
    sendRules({
      rules: rules.map((entry) =>
        entry.kind === "documents" ? { ...entry, isFull: true } : entry,
      ),
    }),
  );
  open();

  expect(
    await screen.findByText(
      "Every member can read them. The server is full: apps hold what is new.",
    ),
  ).toBeInTheDocument();
});

it("says a comment still goes with the passage it quotes, where documents are not accepted", async () => {
  const { rules } = sendRules();
  host.sendRules.mockResolvedValue(
    sendRules({
      rules: rules.map((entry) =>
        entry.kind === "documents" ? { ...entry, rule: "never" } : entry,
      ),
    }),
  );
  open();

  expect(
    await screen.findByText(
      "Every member can read them. Comments still go, with the passage they quote.",
    ),
  ).toBeInTheDocument();
});

it("lists what the server keeps of each kind, and what it always keeps", async () => {
  host.storage.mockResolvedValue(
    storageWith({
      heldBytes: 2.4 * GB,
      percent: 71,
      policy: kept({ afterArchiveDays: 365, maxBytes: 20 * GB }),
    }),
  );
  open();

  expect(await shownRows()).toEqual([
    ["Kind", "Keep", "For", "Up to", "When full", "Stored"],
    [
      "Conversations2.4 GB exist only here. Your rules apply to them too.",
      "",
      "1 year after archive",
      "20 GB",
      "Delete the oldest",
      "14.2 GB71%",
    ],
    ["Documents", "", "Forever", "No limit", "–", "2 MB"],
    ["Deleted and replaced documents", "", "Forever", "No limit", "–", "2 MB"],
    ["Load history", "", "Forever", "No limit", "–", "2 MB"],
    ["Costs", "Always, for the reports", "35 MB"],
    [
      "Tasks, labels and activity",
      "Always, the board needs them",
      "–Not measured",
    ],
    ["Automations", "Until their owner deletes them", "–Not measured"],
    ["Members and devices", "Until they leave", "–Not measured"],
  ]);
  expect(
    screen.getByRole("progressbar", { name: "Conversations, of their limit" }),
  ).toHaveAttribute("data-tone", "brand");
});

it("offers what to do when full once all kinds share a limit", async () => {
  host.storage.mockResolvedValue(
    storageWith(
      {},
      {
        limit: {
          maxBytes: 80 * GB,
          percent: 24,
          runningOut: false,
          revision: 5,
          pending: null,
        },
      },
    ),
  );
  open();

  await choose("Documents: when full Delete the oldest", "Stop receiving");
  expect(
    screen.queryByRole("combobox", {
      name: "Deleted and replaced documents: when full Delete the oldest",
    }),
  ).not.toBeInTheDocument();

  await waitFor(() => {
    expect(host.setPolicy).toHaveBeenCalledExactlyOnceWith({
      orgId: NORTHWIND_ID,
      kind: "documents",
      ...RULES,
      whenFull: "stop",
      confirmed: false,
      revision: 1,
    });
  });
});

it("applies a change that deletes nothing at once, without a question", async () => {
  open();
  host.setPolicy.mockImplementation(() => {
    host.storage.mockResolvedValue(
      storageWith({ policy: kept({ maxAgeDays: 365, revision: 2 }) }),
    );
    return Promise.resolve({ revision: 2 });
  });

  await choose("Conversations: for Forever", "1 year");

  expect(
    await screen.findByRole("combobox", { name: "Conversations: for 1 year" }),
  ).toBeInTheDocument();
  await waitFor(() => {
    expect(host.setPolicy).toHaveBeenCalledExactlyOnceWith({
      ...KEPT_90_DAYS,
      maxAgeDays: 365,
      confirmed: false,
      revision: 1,
    });
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("asks before a change that deletes, says what goes and when, and applies it once confirmed", async () => {
  vi.setSystemTime("2026-12-29T09:00:00.000Z");
  host.preview.mockResolvedValue(DELETES_SOME);
  open();

  await choose("Conversations: for Forever", "90 days");

  const dialog = await screen.findByRole("dialog", {
    name: "Change how conversations are kept?",
  });
  expect(dialog).toHaveTextContent(
    "This deletes about 1.4 GB, for every member. About 240 MB of it exists only on the server: conversations their authors moved. Nothing is deleted before 6 January: members are told, and can bring back their own conversations until then.",
  );
  expect(host.preview).toHaveBeenCalledExactlyOnceWith(KEPT_90_DAYS);
  expect(host.setPolicy).not.toHaveBeenCalled();
  await userEvent.click(
    within(dialog).getByRole("button", { name: /^Delete and apply/ }),
  );

  await waitFor(() => {
    expect(host.setPolicy).toHaveBeenCalledExactlyOnceWith({
      ...KEPT_90_DAYS,
      confirmed: true,
      revision: 1,
    });
  });
  vi.useRealTimers();
});

it("asks before it stops keeping a kind", async () => {
  host.preview.mockResolvedValue({ ...DELETES_SOME, heldBytes: 0 });
  open();

  await userEvent.click(
    await screen.findByRole("switch", { name: "Keep documents" }),
  );

  const dialog = await screen.findByRole("dialog", {
    name: "Stop keeping documents?",
  });
  expect(dialog).toHaveTextContent(
    "members are told, and you can undo it until then.",
  );
  expect(dialog).not.toHaveTextContent("exists only on the server");
});

it("deletes nothing when the admin cancels, and shows the setting as it was", async () => {
  host.preview.mockResolvedValue(DELETES_SOME);
  open();
  await choose("Conversations: for Forever", "90 days");

  await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));

  expect(
    await screen.findByRole("combobox", { name: "Conversations: for Forever" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(host.setPolicy).not.toHaveBeenCalled();
});

it("says that it applied a change over the one someone else made meanwhile", async () => {
  host.setPolicy.mockRejectedValueOnce(refusal("STORAGE.POLICY_CHANGED"));
  host.preview.mockResolvedValueOnce(DELETES_NOTHING);
  host.preview.mockResolvedValue({ ...DELETES_NOTHING, revision: 2 });
  open();
  await rowOf("Conversations");
  host.storage.mockResolvedValue(
    storageWith({ policy: kept({ maxAgeDays: 365, revision: 2 }) }),
  );

  await choose("Conversations: for Forever", "90 days");

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledWith("STORAGE.APPLIED_OVER_ANOTHER");
  });
  expect(host.setPolicy).toHaveBeenLastCalledWith({
    ...KEPT_90_DAYS,
    confirmed: false,
    revision: 2,
  });
});

it("asks again, on the setting as it is now, when someone changed it under the question", async () => {
  host.preview.mockResolvedValueOnce(DELETES_SOME);
  host.preview.mockResolvedValue({
    ...DELETES_SOME,
    bytes: 3 * GB,
    revision: 2,
  });
  host.setPolicy.mockRejectedValueOnce(refusal("STORAGE.POLICY_CHANGED"));
  open();
  await choose("Conversations: for Forever", "90 days");
  const first = await screen.findByRole("dialog");
  host.storage.mockResolvedValue(
    storageWith({ policy: kept({ maxBytes: 40 * GB, revision: 2 }) }),
  );

  await userEvent.click(
    within(first).getByRole("button", { name: /^Delete and apply/ }),
  );

  expect(
    await screen.findByText(
      /^Someone changed this setting meanwhile.*about 3 GB/u,
    ),
  ).toBeInTheDocument();
  await userEvent.click(
    screen.getByRole("button", { name: /^Delete and apply/ }),
  );
  await waitFor(() => {
    expect(host.setPolicy).toHaveBeenLastCalledWith({
      ...KEPT_90_DAYS,
      maxBytes: 40 * GB,
      confirmed: true,
      revision: 2,
    });
  });
});

it("asks when the server finds something to delete that the preview did not", async () => {
  host.preview.mockResolvedValueOnce(DELETES_NOTHING);
  host.preview.mockResolvedValue(DELETES_SOME);
  host.setPolicy.mockRejectedValue(refusal("STORAGE.CONFIRMATION_NEEDED"));
  open();

  await choose("Conversations: for Forever", "90 days");

  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("about 1.4 GB");
  expect(dialog).not.toHaveTextContent("Someone changed");
  expect(host.setPolicy).toHaveBeenCalledTimes(1);
});

it("stops after a few tries on a setting that keeps changing, and says so", async () => {
  host.preview.mockResolvedValue({ ...DELETES_NOTHING, revision: 9 });
  open();

  await choose("Conversations: for Forever", "90 days");

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledOnce();
  });
  expect(
    await screen.findByRole("combobox", { name: "Conversations: for Forever" }),
  ).toBeInTheDocument();
  expect(host.setPolicy).not.toHaveBeenCalled();
});

it("says a change the server refused, and shows the setting as it was", async () => {
  host.setPolicy.mockRejectedValue(new Error("offline"));
  open();

  await choose("Conversations: for Forever", "90 days");

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledOnce();
  });
  expect(
    await screen.findByRole("combobox", { name: "Conversations: for Forever" }),
  ).toBeInTheDocument();
});

it("changes one kind while another waits for its answer", async () => {
  host.preview.mockImplementation(({ kind }) =>
    kind === "conversations"
      ? new Promise(() => undefined)
      : Promise.resolve(DELETES_NOTHING),
  );
  open();
  await choose("Conversations: for Forever", "90 days");

  await choose("Load history: for Forever", "30 days");

  await waitFor(() => {
    expect(host.setPolicy).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ kind: "load", maxAgeDays: 30 }),
    );
  });
  expect(await rowOf("Conversations")).toHaveAttribute("aria-busy", "true");
});

it("joins two changes of one kind, made before the first is saved", async () => {
  const first = Promise.withResolvers<unknown>();
  host.setPolicy.mockReturnValueOnce(first.promise);
  host.setPolicy.mockResolvedValue({ revision: 3 });
  host.preview.mockResolvedValueOnce(DELETES_NOTHING);
  host.preview.mockResolvedValue({ ...DELETES_NOTHING, revision: 2 });
  open();
  await choose("Conversations: for Forever", "90 days");
  await choose("Conversations: up to No limit", "20 GB");
  host.storage.mockResolvedValue(
    storageWith({ policy: kept({ maxAgeDays: 90, revision: 2 }) }),
  );

  await act(async () => {
    first.resolve({ revision: 2 });
    await first.promise;
  });

  await waitFor(() => {
    expect(host.setPolicy).toHaveBeenLastCalledWith({
      ...KEPT_90_DAYS,
      maxBytes: 20 * GB,
      confirmed: false,
      revision: 2,
    });
  });
});

it("shows a deletion to come and undoes it at once", async () => {
  host.storage.mockResolvedValue(
    storageWith({
      policy: kept({ maxAgeDays: 90 }),
      pending: {
        effectiveAt: "2027-01-05T09:00:00.000Z",
        bytes: 1.4 * GB,
        count: 9,
        replaces: RULES,
      },
    }),
  );
  host.undo.mockReturnValue(new Promise(() => undefined));
  open();
  expect(
    await screen.findByText("Deletes 1.4 GB on 5 January"),
  ).toBeInTheDocument();

  await userEvent.click(
    screen.getByRole("button", { name: "Undo the deletion of conversations" }),
  );

  expect(
    await screen.findByRole("combobox", { name: "Conversations: for Forever" }),
  ).toBeInTheDocument();
  expect(screen.queryByText(/^Deletes/u)).not.toBeInTheDocument();
  expect(
    screen.getByRole("switch", { name: "Keep conversations" }),
  ).toHaveFocus();
  expect(host.undo).toHaveBeenCalledExactlyOnceWith({
    orgId: NORTHWIND_ID,
    kind: "conversations",
    revision: 1,
  });
});

it("undoes a deletion only once the change before it is saved", async () => {
  const saved = Promise.withResolvers<unknown>();
  const pending = {
    effectiveAt: "2027-01-05T09:00:00.000Z",
    bytes: GB,
    count: 9,
    replaces: RULES,
  };
  host.setPolicy.mockReturnValue(saved.promise);
  host.storage.mockResolvedValue(storageWith({ pending }));
  open();
  await choose("Conversations: for Forever", "90 days");
  await userEvent.click(
    screen.getByRole("button", { name: "Undo the deletion of conversations" }),
  );
  expect(host.undo).not.toHaveBeenCalled();

  host.storage.mockResolvedValue(
    storageWith({ policy: { ...RULES, revision: 2 }, pending }),
  );
  await act(async () => {
    saved.resolve({ revision: 2 });
    await saved.promise;
  });

  await waitFor(() => {
    expect(host.undo).toHaveBeenCalledExactlyOnceWith({
      orgId: NORTHWIND_ID,
      kind: "conversations",
      revision: 2,
    });
  });
});

it("limits all kinds together at once when the server holds less", async () => {
  host.setLimit.mockReturnValue(new Promise(() => undefined));
  open();

  await choose("Most the server may keep No limit", "80 GB");

  expect(
    await screen.findByRole("combobox", {
      name: "Most the server may keep 80 GB",
    }),
  ).toBeInTheDocument();
  expect(host.setLimit).toHaveBeenCalledExactlyOnceWith({
    orgId: NORTHWIND_ID,
    maxBytes: 80 * GB,
    revision: 5,
  });
});

it.each([
  {
    what: "what it deletes and when",
    preview: { bytes: 10 * GB, effectiveAt: "2027-01-09T09:00:00.000Z" },
    says: "To make room, it deletes about 10 GB, the oldest of each kind set to “Delete the oldest”, for every member. Nothing is deleted before 9 January: you can undo it until then.",
    confirm: /^Delete and apply/u,
  },
  {
    what: "that a server deletes at once",
    preview: { bytes: 10 * GB, effectiveAt: null },
    says: "This server deletes it at once, and it cannot be undone.",
    confirm: /^Delete and apply/u,
  },
  {
    what: "that a limit which waits deletes nothing today",
    preview: { bytes: 0, effectiveAt: "2027-01-09T09:00:00.000Z" },
    says: "It deletes nothing today. The new limit starts on 9 January: you can undo it until then.",
    confirm: /^Apply/u,
  },
])(
  "asks before a limit, and says $what",
  async ({ preview, says, confirm }) => {
    host.previewLimit.mockResolvedValue(preview);
    host.storage.mockResolvedValue(storageWith({}, { total: 30 * GB }));
    open();

    await choose("Most the server may keep No limit", "80 GB");

    const dialog = await screen.findByRole("dialog", {
      name: "Limit the server to 80 GB?",
    });
    expect(dialog).toHaveTextContent(`It keeps 30 GB today.`);
    expect(dialog).toHaveTextContent(says);
    expect(host.previewLimit).toHaveBeenCalledExactlyOnceWith({
      orgId: NORTHWIND_ID,
      maxBytes: 80 * GB,
    });
    expect(host.setLimit).not.toHaveBeenCalled();
    await userEvent.click(
      within(dialog).getByRole("button", { name: confirm }),
    );
    await waitFor(() => {
      expect(host.setLimit).toHaveBeenCalledOnce();
    });
  },
);

it("asks nothing for a limit that deletes nothing and does not wait", async () => {
  host.storage.mockResolvedValue(storageWith({}, { total: 30 * GB }));
  open();

  await choose("Most the server may keep No limit", "20 GB");

  await waitFor(() => {
    expect(host.setLimit).toHaveBeenCalledOnce();
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("keeps the limit as it was when the admin cancels, or when it could not be previewed", async () => {
  host.previewLimit.mockResolvedValueOnce({
    bytes: GB,
    effectiveAt: "2027-01-09T09:00:00.000Z",
  });
  host.previewLimit.mockRejectedValueOnce(refusal("SERVER.UNREACHABLE"));
  open();
  await choose("Most the server may keep No limit", "20 GB");
  await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await choose("Most the server may keep No limit", "40 GB");

  await waitFor(() => {
    expect(host.notify).toHaveBeenCalledOnce();
  });
  expect(
    await screen.findByRole("combobox", {
      name: "Most the server may keep No limit",
    }),
  ).toBeInTheDocument();
  expect(host.setLimit).not.toHaveBeenCalled();
});

it("shows a smaller limit that waits, and undoes it by putting the one before back", async () => {
  host.setLimit.mockReturnValue(new Promise(() => undefined));
  host.storage.mockResolvedValue(
    storageWith(
      {},
      {
        limit: {
          maxBytes: 20 * GB,
          percent: 71,
          runningOut: false,
          revision: 6,
          pending: {
            effectiveAt: "2027-01-05T09:00:00.000Z",
            bytes: 1.4 * GB,
            replaces: 80 * GB,
          },
        },
      },
    ),
  );
  open();
  expect(
    await screen.findByText("Deletes 1.4 GB on 5 January"),
  ).toBeInTheDocument();

  await userEvent.click(
    screen.getByRole("button", { name: "Undo the change of the limit" }),
  );

  expect(
    await screen.findByRole("combobox", {
      name: "Most the server may keep 80 GB",
    }),
  ).toHaveFocus();
  expect(screen.queryByText(/^Deletes/u)).not.toBeInTheDocument();
  expect(host.setLimit).toHaveBeenCalledExactlyOnceWith({
    orgId: NORTHWIND_ID,
    maxBytes: 80 * GB,
    revision: 6,
  });
});

it.each([
  { percent: 97, title: "Close to the limit" },
  { percent: 209, title: "Over the limit" },
])("warns at $percent% of the limit", async ({ percent, title }) => {
  host.storage.mockResolvedValue(
    storageWith(
      {},
      {
        limit: {
          maxBytes: 20 * GB,
          percent,
          runningOut: true,
          revision: 5,
          pending: null,
        },
      },
    ),
  );
  open();

  expect(await screen.findByText(title)).toBeInTheDocument();
  expect(
    screen.getByText(
      `${String(percent)}% is used. Set a rule above, or raise the limit.`,
    ),
  ).toBeInTheDocument();
});

it("shows how full a kind is as the server says it", async () => {
  host.storage.mockResolvedValue(
    storageWith({
      percent: 71,
      runningOut: false,
      policy: kept({ maxBytes: 20 * GB }),
    }),
  );
  open();

  expect(await rowOf("Conversations")).toHaveTextContent("71%");
});

it("shows a member every rule, no size and nothing to change", async () => {
  host.server.mockResolvedValue({ connections: [MEMBER] });
  open();

  const rows = await shownRows();
  expect(rows.slice(0, 4)).toEqual([
    ["Kind", "Keep", "For", "Up to", "When full"],
    [
      "ConversationsDeletes some of it on 5 January",
      "Yes",
      "90 days",
      "20 GB",
      "Delete the oldest",
    ],
    ["Documents", "No", "Not kept"],
    ["Costs", "Always, for the reports"],
  ]);
  expect(screen.getByText("80 GB")).toBeInTheDocument();
  expect(
    screen.getByText(/Only owners and admins can change it\.$/u),
  ).toBeInTheDocument();
  expect(rule("Costs", "Required")).toBeDisabled();
  expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "See usage in Insights" }),
  ).not.toBeInTheDocument();
  expect(host.storage).not.toHaveBeenCalled();
});

it("keeps what an older server can set, and says what it cannot", async () => {
  host.sendRules.mockResolvedValue(
    sendRules({ isOffered: false, revision: null }),
  );
  host.storage.mockResolvedValue(
    storageWith({ policy: kept({ maxBytes: 20 * GB }) }, { limit: null }),
  );
  host.preview.mockResolvedValue({
    ...DELETES_SOME,
    heldBytes: null,
    effectiveAt: null,
  });
  open();

  expect(
    await screen.findByText(
      /^This server is too old to set what members send/u,
    ),
  ).toBeInTheDocument();
  expect(rule("Costs", "Required")).toBeDisabled();
  expect(
    screen.getByText(/^This server is too old for one limit on all kinds/u),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("combobox", { name: /when full/u }),
  ).not.toBeInTheDocument();

  await choose("Conversations: for Forever", "90 days");

  expect(await screen.findByRole("dialog")).toHaveTextContent(
    "This server deletes it at once, and it cannot be undone.",
  );
});

it("tells a member that an older server does not say what it keeps", async () => {
  host.server.mockResolvedValue({ connections: [MEMBER] });
  host.policies.mockRejectedValue(refusal("SERVER.TOO_OLD"));
  open();

  expect(
    await screen.findByText(
      "This server is too old to tell members what it keeps. Ask an owner or an admin.",
    ),
  ).toBeInTheDocument();
  expect(rule("Costs", "Required")).toBeChecked();
});

it("reads again a section that could not be loaded, and shows the other", async () => {
  host.storage.mockRejectedValueOnce(new Error("offline"));
  open();
  expect(
    await screen.findByText("This could not be loaded."),
  ).toBeInTheDocument();
  expect(rule("Costs", "Required")).toBeChecked();

  await userEvent.click(
    screen.getByRole("button", { name: /Try again|Retry/ }),
  );

  expect(await rowOf("Conversations")).toBeInTheDocument();
});

it("asks which organization to show from Personal", async () => {
  const acme = "0193f5a0-7c1e-7a00-8000-000000000002";
  host.preferences.mockResolvedValue(preferencesShowing(null));
  host.server.mockResolvedValue({
    connections: [
      ADMIN,
      { ...MEMBER, orgId: acme, organisation: { name: "Acme" } },
    ],
  });
  host.setPreference.mockImplementation(() => {
    host.preferences.mockResolvedValue(preferencesShowing(acme));
    return Promise.resolve(null);
  });
  open();

  expect(await screen.findByText("Acme")).toBeInTheDocument();
  await userEvent.click(screen.getByRole("button", { name: "Open Acme" }));

  expect(
    await screen.findByText(
      "What members send to Acme, and what its server keeps. Only owners and admins can change it.",
    ),
  ).toBeInTheDocument();
});

it("leads to the connection when there is no organization", async () => {
  host.preferences.mockResolvedValue(preferencesShowing(null));
  host.server.mockResolvedValue({ connections: [] });
  open();

  expect(
    await screen.findByRole("link", { name: "Connect to an organization" }),
  ).toHaveAttribute("href", "/settings/organization");
});

it("says that the storage is running out, above the rules", async () => {
  const { queryClient } = open();
  await rowOf("Conversations");
  const since = "2026-12-01T10:00:00.000Z";

  act(() => {
    queryClient.setQueryData(orpc.insights.watchStorageStatus.key(), {
      organisations: [
        {
          orgId: NORTHWIND_ID,
          storageNumber: 1,
          runningOut: true,
          since,
          detail: [
            {
              subject: "conversations",
              bytes: 38_400_000_000,
              limit: 40_000_000_000,
              percent: 96,
              perMonth: null,
              fullInDays: null,
              since,
            },
          ],
        },
      ],
      next: 1,
    });
  });

  expect(
    await screen.findByText("Conversations are at 96% of their limit"),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Open Server storage" }),
  ).not.toBeInTheDocument();
});
