import { ORPCError } from "@orpc/client";
import type {
  DeviceStorageChoices,
  MoveToPersonalFacts,
  Server,
} from "@repo/sdk";
import type { AgentAccountOverviewSnapshot } from "@repo/sdk/agent-account";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import {
  HOME_ACCOUNT,
  overviewOf,
  WORK_ACCOUNT,
} from "~/__tests__/agent-accounts";
import { scopeSettings, storageChoices } from "~/__tests__/device-storage";
import { NORTHWIND_ID, serverWith } from "~/__tests__/server-state";
import { Button } from "~/components/ui/button";
import { MoveConfirmContainer } from "~/features/move-task/move-confirm.container";
import {
  type MoveTarget,
  useMoveRequest,
  useMoveRequestActions,
} from "~/hooks/use-move-request";
import { notify, notifyWithAction } from "~/lib/notify";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const NORTHWIND = { orgId: NORTHWIND_ID, name: "Northwind" };
const PERSONAL = { orgId: null, name: "Personal", from: NORTHWIND } as const;
const WHAT_MOVES =
  "The task moves to the Northwind space, and you keep working on it as before. Your team will see the task, its documents and its comments.";

const host = vi.hoisted(() => ({
  agent: "claude",
  get: vi.fn<() => Promise<Server>>(),
  check: vi.fn<(input: unknown) => Promise<null>>(),
  choices: vi.fn<() => Promise<DeviceStorageChoices>>(),
  move: vi.fn<(input: unknown) => Promise<null>>(),
  moveToPersonal: vi.fn<(input: unknown) => Promise<null>>(),
  facts: vi.fn<(input: unknown) => Promise<MoveToPersonalFacts>>(),
  setPreference: vi.fn<(input: unknown) => Promise<null>>(),
  accounts: vi.fn<() => Promise<AgentAccountOverviewSnapshot>>(),
  never: () => new Promise<never>(() => undefined),
}));

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({
    agentAccount: { overview: host.accounts },
    deviceStorage: { choices: host.choices },
    server: { get: host.get, check: host.check },
    preference: { set: host.setPreference },
    task: {
      list: async () => {
        const { taskListOf } = await import("~/__tests__/task-list");
        return taskListOf(TASK_ID, [host.agent]);
      },
      moveToOrganisation: host.move,
      moveToPersonal: host.moveToPersonal,
      moveToPersonalFacts: host.facts,
    },
  }),
);

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  const shown = vi.fn();
  return {
    notify: shown,
    notifyWithAction: vi.fn(),
    notifyFailure: failureNoticeOn(shown),
  };
});

function answerCopies(
  copiesConversations: boolean | null,
  link: "reachable" | "unreachable" | "unchecked" = "reachable",
): void {
  host.get.mockResolvedValue(
    serverWith(
      {
        organisation: { name: "Northwind" },
        server: {
          origin: "https://verdikt.northwind.dev",
          host: "verdikt.northwind.dev",
        },
        account: { email: "alex@northwind.dev", role: "member", name: null },
        link,
        incompatibility: null,
        copiesConversations,
        deletesConversations: copiesConversations,
        membersReadInsights: null,
      },
      null,
    ),
  );
}

function answerSends(settings: Parameters<typeof scopeSettings>[1] = {}): void {
  host.choices.mockResolvedValue(
    storageChoices([scopeSettings(NORTHWIND_ID, settings)]),
  );
}

beforeEach(() => {
  host.agent = "claude";
  host.accounts.mockReset();
  host.accounts.mockReturnValue(host.never());
  host.get.mockReset();
  answerCopies(true);
  host.choices.mockReset();
  answerSends();
  host.check.mockReset();
  host.check.mockReturnValue(host.never());
  host.move.mockReset();
  host.move.mockResolvedValue(null);
  host.moveToPersonal.mockReset();
  host.moveToPersonal.mockResolvedValue(null);
  host.facts.mockReset();
  host.facts.mockResolvedValue({ membersCommented: false });
  host.setPreference.mockReset();
  host.setPreference.mockResolvedValue(null);
  vi.mocked(notify).mockReset();
  vi.mocked(notifyWithAction).mockReset();
});

function Screen({ target }: { target: MoveTarget }) {
  const { ask } = useMoveRequestActions();
  const asked = useMoveRequest();
  return (
    <>
      <Button
        onClick={(event) => {
          ask({
            taskId: TASK_ID,
            target,
            opener: event.currentTarget,
          });
        }}
      >
        More actions
      </Button>
      <p>{asked === null ? "Nothing asked" : "Asked"}</p>
      <MoveConfirmContainer />
      <Outlet />
    </>
  );
}

async function openQuestion(
  target: MoveTarget = NORTHWIND,
): Promise<HTMLElement> {
  const { result } = renderHook(() => useMoveRequestActions());
  act(() => {
    result.current.close();
  });
  const rootRoute = createRootRoute({
    component: () => <Screen target={target} />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      createRoute({ getParentRoute: () => rootRoute, path: "/" }),
      createRoute({
        getParentRoute: () => rootRoute,
        path: "/tasks/$taskId",
        component: () => <p>The task</p>,
      }),
    ]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  await userEvent.click(
    await screen.findByRole("button", { name: "More actions" }),
  );
  return screen.findByRole("dialog", { name: `Move to ${target.name}?` });
}

function descriptionOf(dialog: HTMLElement): string | null {
  const id = dialog.getAttribute("aria-describedby") ?? "";
  return document.getElementById(id)?.textContent ?? null;
}

it.each([
  {
    copies: true,
    says: " Its conversations are copied to the server, and no other member sees them. Its costs are sent too.",
  },
  { copies: false, says: " Its costs are sent too." },
  {
    copies: null,
    says: " If the server keeps conversations, the task's are copied to it, and no other member sees them.",
  },
])(
  "says what goes to the organisation, and what becomes of the conversations when the server copies them: $copies",
  async ({ copies, says }) => {
    answerCopies(copies);

    const dialog = await openQuestion();

    await waitFor(() => {
      expect(descriptionOf(dialog)).toBe(`${WHAT_MOVES}${says}`);
    });
    expect(host.move).not.toHaveBeenCalled();
  },
);

it.each([
  {
    what: "no documents",
    rules: { documents: "never" },
    says: "Your team will see the task and its comments, with the passages they quote. Its documents are not sent.",
  },
  {
    what: "no conversations",
    rules: { conversations: "never" },
    says: "Its conversations are not sent.",
  },
  {
    what: "the rest of the conversations",
    rules: { side: "required" },
    says: "Its conversations are copied to the server with the rest of them, such as subagents and large results, which can hold code. No other member sees them.",
  },
] as const)(
  "says what is really sent when the rules send $what",
  async ({ rules, says }) => {
    answerSends({ rules });

    const dialog = await openQuestion();

    await waitFor(() => {
      expect(descriptionOf(dialog)).toContain(says);
    });
  },
);

it("does not name the costs when they are not sent", async () => {
  answerSends({ rules: { costs: "never" } });

  const dialog = await openQuestion();

  await waitFor(() => {
    expect(descriptionOf(dialog)).toContain("Its conversations are copied");
  });
  expect(descriptionOf(dialog)).not.toContain("costs");
});

it("opens before the host answers, without claiming to know what the server keeps", async () => {
  host.get.mockReturnValue(host.never());

  const dialog = await openQuestion();

  expect(descriptionOf(dialog)).toContain("If the server keeps conversations");
});

it("asks the server again while it is open, and follows what it answers", async () => {
  const answered = Promise.withResolvers<null>();
  host.check.mockReturnValue(answered.promise);
  answerCopies(false);
  const dialog = await openQuestion();
  await waitFor(() => {
    expect(descriptionOf(dialog)).toBe(`${WHAT_MOVES} Its costs are sent too.`);
  });
  expect(host.check).toHaveBeenCalledExactlyOnceWith({ orgId: NORTHWIND_ID });

  answerCopies(true);
  answered.resolve(null);

  await waitFor(() => {
    expect(descriptionOf(dialog)).toContain("Its conversations are copied");
  });
});

it("closes and says so when the session of the organisation turns out to have ended", async () => {
  const answered = Promise.withResolvers<null>();
  host.check.mockReturnValue(answered.promise);
  await openQuestion();

  host.get.mockResolvedValue({ connections: [], shown: null });
  answered.reject(new ORPCError("SERVER.SESSION_ENDED"));

  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(screen.getByText("Nothing asked")).toBeInTheDocument();
  await waitFor(() => {
    expect(notify).toHaveBeenCalledWith("SERVER.SESSION_ENDED", {
      organisation: "Northwind",
    });
  });
  expect(host.move).not.toHaveBeenCalled();
});

it("offers Move as an ordinary action, not a destructive one", async () => {
  await openQuestion();

  expect(screen.getByRole("button", { name: /^Move/ })).toHaveAttribute(
    "data-variant",
    "default",
  );
});

it.each([
  [
    "Cancel",
    async () => {
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    },
  ],
  [
    "Escape",
    async () => {
      await userEvent.keyboard("{Escape}");
    },
  ],
])("moves nothing on %s and gives the focus back", async (_way, leave) => {
  await openQuestion();

  await leave();

  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(screen.getByText("Nothing asked")).toBeInTheDocument();
  await waitFor(() => {
    expect(screen.getByRole("button", { name: "More actions" })).toHaveFocus();
  });
  expect(host.move).not.toHaveBeenCalled();
});

it("moves once confirmed, says where the task went, and opens it there from the toast", async () => {
  await openQuestion();

  await userEvent.click(screen.getByRole("button", { name: /^Move/ }));

  await waitFor(() => {
    expect(notifyWithAction).toHaveBeenCalledWith("TASK.MOVED", {
      values: { organisation: "Northwind" },
      onAction: expect.any(Function),
    });
  });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(host.move).toHaveBeenCalledExactlyOnceWith({
    taskId: TASK_ID,
    orgId: NORTHWIND_ID,
  });

  act(() => {
    vi.mocked(notifyWithAction).mock.calls[0]?.[1].onAction();
  });

  expect(await screen.findByText("The task")).toBeInTheDocument();
  expect(host.setPreference).toHaveBeenCalledWith({
    name: "currentOrganisation",
    value: NORTHWIND_ID,
  });
});

it("says why a move failed by its code", async () => {
  host.move.mockRejectedValue(new Error("the host failed"));
  await openQuestion();

  await userEvent.click(screen.getByRole("button", { name: /^Move/ }));

  await waitFor(() => {
    expect(notify).toHaveBeenCalledWith("UNEXPECTED");
  });
  expect(notifyWithAction).not.toHaveBeenCalled();
});

it("asks before a task goes back to Personal, at once, then says what the host knows of the teammates' comments", async () => {
  const answered = Promise.withResolvers<MoveToPersonalFacts>();
  host.get.mockReturnValue(host.never());
  host.facts.mockReturnValue(answered.promise);

  const dialog = await openQuestion(PERSONAL);
  expect(dialog).toHaveTextContent("The task leaves Northwind");
  expect(dialog).not.toHaveTextContent("teammates' comments");

  answered.resolve({ membersCommented: true });

  await waitFor(() => {
    expect(dialog).toHaveTextContent("Your teammates' comments");
  });
  expect(host.facts).toHaveBeenCalledWith({ taskId: TASK_ID });
  expect(host.moveToPersonal).not.toHaveBeenCalled();
});

it("checks the server of the organisation the task leaves, and follows what it answers", async () => {
  const answered = Promise.withResolvers<null>();
  host.check.mockReturnValue(answered.promise);
  const dialog = await openQuestion(PERSONAL);
  await waitFor(() => {
    expect(dialog).toHaveTextContent("Your team no longer sees it");
  });
  expect(host.check).toHaveBeenCalledExactlyOnceWith({ orgId: NORTHWIND_ID });

  answerCopies(true, "unreachable");
  answered.resolve(null);

  await waitFor(() => {
    expect(dialog).toHaveTextContent("The server can't be reached");
  });
  expect(dialog).not.toHaveTextContent("no longer sees");
});

it.each([
  {
    link: "reachable",
    says: "Your team no longer sees it, its documents",
    code: "TASK.MOVED_TO_PERSONAL",
  },
  {
    link: "unreachable",
    says: "The server can't be reached",
    code: "TASK.MOVED_OUT_OF_REACH",
  },
  {
    link: "unchecked",
    says: "Your team no longer sees it once the server is reached.",
    code: "TASK.MOVED_OUT_OF_REACH",
  },
] as const)(
  "moves the task to Personal once confirmed with the server $link, says so, and opens it there from the toast",
  async ({ link, says, code }) => {
    answerCopies(true, link);
    const dialog = await openQuestion(PERSONAL);
    await waitFor(() => {
      expect(dialog).toHaveTextContent(says);
    });

    await userEvent.click(screen.getByRole("button", { name: /^Move/ }));

    await waitFor(() => {
      expect(notifyWithAction).toHaveBeenCalledWith(code, {
        values: {},
        onAction: expect.any(Function),
      });
    });
    expect(host.moveToPersonal).toHaveBeenCalledExactlyOnceWith({
      taskId: TASK_ID,
      leavesBehind: false,
    });
    expect(host.move).not.toHaveBeenCalled();

    act(() => {
      vi.mocked(notifyWithAction).mock.calls[0]?.[1].onAction();
    });

    expect(await screen.findByText("The task")).toBeInTheDocument();
  },
);

it("says the folder is missing when the host refuses the move for it", async () => {
  host.moveToPersonal.mockRejectedValue(new ORPCError("TASK.FOLDER_MISSING"));
  await openQuestion(PERSONAL);

  await userEvent.click(screen.getByRole("button", { name: /^Move/ }));

  await waitFor(() => {
    expect(notify).toHaveBeenCalledWith("TASK.FOLDER_MISSING");
  });
  expect(notifyWithAction).not.toHaveBeenCalled();
});

it.each([
  [
    NORTHWIND,
    WORK_ACCOUNT.id,
    "From their next start, its Claude sessions use robin@acme.example.com, the account of Northwind. Their conversations come along.",
  ],
  [
    PERSONAL,
    WORK_ACCOUNT.id,
    "From their next start, its Claude sessions use robin@example.com, the account of Personal. Their conversations come along.",
  ],
  [
    NORTHWIND,
    null,
    "At the next start, Verdikt asks which Claude account Northwind uses. The conversations come along.",
  ],
])(
  "says which account the sessions take in %o when it uses %s",
  async (target, accountId, text) => {
    host.accounts.mockResolvedValue({
      overview: overviewOf({
        spaces: { personal: HOME_ACCOUNT.id, [NORTHWIND_ID]: accountId },
      }),
      next: 1,
    });

    const dialog = await openQuestion(target);

    await waitFor(() => {
      expect(dialog).toHaveTextContent(text);
    });
  },
);

it.each([
  ["both spaces use the same one", [HOME_ACCOUNT, WORK_ACCOUNT]],
  ["there is a single one", [HOME_ACCOUNT]],
])("says nothing about accounts when %s", async (_, accounts) => {
  host.accounts.mockResolvedValue({
    overview: overviewOf({
      accounts,
      spaces: { personal: HOME_ACCOUNT.id, [NORTHWIND_ID]: HOME_ACCOUNT.id },
    }),
    next: 1,
  });

  const dialog = await openQuestion();
  await waitFor(() => {
    expect(descriptionOf(dialog)).toContain("Its conversations are copied");
  });

  expect(dialog).not.toHaveTextContent(/account/u);
});

it("says nothing about accounts for a task whose agents have none", async () => {
  host.agent = "codex";
  host.accounts.mockResolvedValue({ overview: overviewOf(), next: 1 });

  const dialog = await openQuestion();
  await waitFor(() => {
    expect(descriptionOf(dialog)).toContain("Its conversations are copied");
  });

  expect(dialog).not.toHaveTextContent(/account/u);
});
