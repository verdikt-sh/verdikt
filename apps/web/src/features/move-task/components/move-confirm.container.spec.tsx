import { ORPCError } from "@orpc/client";
import type { Server } from "@repo/sdk";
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

import { NORTHWIND_ID, serverWith } from "~/__tests__/server-state";
import { Button } from "~/components/ui/button";
import { MoveConfirmContainer } from "~/features/move-task/move-confirm.container";
import {
  useMoveRequest,
  useMoveRequestActions,
} from "~/hooks/use-move-request";
import { notify, notifyWithAction } from "~/lib/notify";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const NORTHWIND = { orgId: NORTHWIND_ID, name: "Northwind" };
const WHAT_MOVES =
  "The task moves to the Northwind space, and you keep working on it as before. Your team will see the task, its documents and its comments.";

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<Server>>(),
  check: vi.fn<(input: unknown) => Promise<null>>(),
  move: vi.fn<(input: unknown) => Promise<null>>(),
  setPreference: vi.fn<(input: unknown) => Promise<null>>(),
  never: () => new Promise<never>(() => undefined),
}));

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({
    server: { get: host.get, check: host.check },
    preference: { set: host.setPreference },
    task: { moveToOrganisation: host.move },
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

function answerCopies(copiesConversations: boolean | null): void {
  host.get.mockResolvedValue(
    serverWith(
      {
        organisation: { name: "Northwind" },
        server: {
          origin: "https://verdikt.northwind.dev",
          host: "verdikt.northwind.dev",
        },
        account: { email: "alex@northwind.dev", role: "member", name: null },
        link: "reachable",
        incompatibility: null,
        copiesConversations,
      },
      null,
    ),
  );
}

beforeEach(() => {
  host.get.mockReset();
  answerCopies(true);
  host.check.mockReset();
  host.check.mockReturnValue(host.never());
  host.move.mockReset();
  host.move.mockResolvedValue(null);
  host.setPreference.mockReset();
  host.setPreference.mockResolvedValue(null);
  vi.mocked(notify).mockReset();
  vi.mocked(notifyWithAction).mockReset();
});

function Screen() {
  const { ask } = useMoveRequestActions();
  const asked = useMoveRequest();
  return (
    <>
      <Button
        onClick={(event) => {
          ask({
            taskId: TASK_ID,
            target: NORTHWIND,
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

async function openQuestion(): Promise<HTMLElement> {
  const { result } = renderHook(() => useMoveRequestActions());
  act(() => {
    result.current.close();
  });
  const rootRoute = createRootRoute({ component: Screen });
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
  return screen.findByRole("dialog", { name: "Move to Northwind?" });
}

function descriptionOf(dialog: HTMLElement): string | null {
  const id = dialog.getAttribute("aria-describedby") ?? "";
  return document.getElementById(id)?.textContent ?? null;
}

it.each([
  {
    copies: true,
    says: " Its conversations are copied to the server, and no other member sees them.",
  },
  { copies: false, says: "" },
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
    expect(descriptionOf(dialog)).toBe(WHAT_MOVES);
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
