import type {
  ApproveOccurrenceInput,
  Occurrence,
  OccurrenceDetail,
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
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { automation, occurrence, triggerEvent } from "~/__tests__/automations";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { flowTrust, startTool } from "~/__tests__/tools";
import {
  HeaderSlot,
  HeaderSlotProvider,
} from "~/components/app-shell/header-slot";
import { TooltipProvider } from "~/components/ui/tooltip";
import { AutomationRunContainer } from "~/features/automations/automation-run.container";
import { LOADS_OUTSIDE } from "~/lib/tool-approval";

type Question = OccurrenceDetail["questions"][number];

type Hold = NonNullable<Occurrence["hold"]>;

const host = vi.hoisted(() => ({
  runs: vi.fn<() => Occurrence[]>(),
  occurrence: vi.fn<() => Promise<OccurrenceDetail>>(),
  approve:
    vi.fn<
      (input: ApproveOccurrenceInput) => Promise<{ occurrence: Occurrence }>
    >(),
  skip: vi.fn<(input: { id: string }) => Promise<{ occurrence: Occurrence }>>(),
  notice: vi.fn<(code: string, values?: object) => void>(),
}));

vi.mock("~/lib/notify", async (original) => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return {
    ...(await original<object>()),
    notifyFailure: failureNoticeOn(host.notice),
  };
});

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    automation: {
      get: () =>
        Promise.resolve({
          automation: {
            automation: automation({ runs: host.runs() }),
            launchText: null,
            agent: null,
            inputs: {},
            secretInputs: [{ name: "token", kept: true }],
            needsEvent: false,
            askedEvents: [],
            queued: [],
          },
        }),
      occurrence: () => host.occurrence(),
      approve: (input) => host.approve(input),
      skip: (input) => host.skip(input),
    },
  });
});

const RUN = occurrence({ status: "held" });

const HISTORY = `/automations/${RUN.automationId}`;

const QUESTION: Question = {
  root: "/code/client-reports",
  role: "flow",
  level: "project",
  script: "scripts/collect.sh",
  reason: "changed",
  fingerprint: "one",
  content: "echo one",
  diff: null,
};

const NO_HOLD: Hold = {
  reason: "error",
  scripts: [],
  commands: [],
  secrets: [],
  servers: [],
  problem: null,
};

function held(
  hold: Partial<Hold>,
  questions: readonly Question[] = [],
): OccurrenceDetail {
  return {
    occurrence: { ...RUN, hold: { ...NO_HOLD, ...hold } },
    questions: [...questions],
    tools: [],
    flowTrusts: [],
  };
}

function scripts(...questions: Question[]): OccurrenceDetail {
  return held({ reason: "scripts" }, questions);
}

beforeEach(() => {
  for (const mock of Object.values(host)) mock.mockReset();
  host.runs.mockReturnValue([]);
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function openRun() {
  const rootRoute = createRootRoute({
    component: () => (
      <TooltipProvider>
        <HeaderSlotProvider>
          <HeaderSlot name="title" />
          <Outlet />
        </HeaderSlotProvider>
      </TooltipProvider>
    ),
  });
  const appRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: "_app",
    component: Outlet,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([
      appRoute.addChildren([
        createRoute({
          getParentRoute: () => appRoute,
          path: "/automations/$automationId",
        }),
        createRoute({
          getParentRoute: () => appRoute,
          path: "/automations/$automationId_/runs/$occurrenceId",
          component: AutomationRunContainer,
        }).update({
          id: "/automations/$automationId_/runs/$occurrenceId",
          path: "/automations/$automationId/runs/$occurrenceId",
        } as never),
      ]),
    ]),
    history: createMemoryHistory({
      initialEntries: [`${HISTORY}/runs/${RUN.id}`],
    }),
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return {
    pathname: () => router.state.location.pathname,
  };
}

function press(name: string): void {
  fireEvent.click(screen.getByRole("button", { name }));
}

it("shows the script that changed, and approves only what it shows", async () => {
  host.occurrence.mockResolvedValue(scripts(QUESTION));
  host.approve.mockReturnValue(new Promise(() => undefined));
  openRun();

  expect(
    await screen.findByText("A script changed since you approved it."),
  ).toBeVisible();
  expect(screen.getByText("scripts/collect.sh")).toBeVisible();
  expect(screen.getByText("echo one")).toBeVisible();

  press("Approve and run");

  expect(await screen.findByText("Starting this run")).toBeVisible();
  await vi.waitFor(() => {
    expect(host.approve).toHaveBeenCalledWith({
      id: RUN.id,
      shown: [
        {
          root: "/code/client-reports",
          script: "scripts/collect.sh",
          fingerprint: "one",
        },
      ],
      shownTools: [],
      shownFlowTrusts: [],
    });
  });
});

it("shows the tool nobody approved, and approves it by its name", async () => {
  host.occurrence.mockResolvedValue({
    ...scripts(),
    tools: [startTool({ name: "collect", loadsOutside: true })],
  });
  host.approve.mockReturnValue(new Promise(() => undefined));
  openRun();

  expect(
    await screen.findByText("You have not approved this script yet."),
  ).toBeVisible();
  expect(screen.getByText("echo collect")).toBeVisible();
  expect(screen.getByText(LOADS_OUTSIDE)).toBeVisible();

  press("Approve and run");

  await vi.waitFor(() => {
    expect(host.approve).toHaveBeenCalledWith({
      id: RUN.id,
      shown: [],
      shownTools: [{ name: "collect", fingerprint: "collect-one" }],
      shownFlowTrusts: [],
    });
  });
});

it("shows the flow whose trust-tools line nobody approved, and approves it", async () => {
  const trust = flowTrust({ flow: "report" });
  host.occurrence.mockResolvedValue({ ...scripts(), flowTrusts: [trust] });
  host.approve.mockReturnValue(new Promise(() => undefined));
  openRun();

  expect(
    await screen.findByText("The tools of /report are not approved yet."),
  ).toBeVisible();
  expect(screen.getByText(trust.path)).toBeVisible();

  press("Approve and run");

  await vi.waitFor(() => {
    expect(host.approve).toHaveBeenCalledWith({
      id: RUN.id,
      shown: [],
      shownTools: [],
      shownFlowTrusts: [{ flow: "report", fingerprint: trust.fingerprint }],
    });
  });
});

it("stays held on a script that changed again, and shows what is there now", async () => {
  host.occurrence.mockResolvedValue(scripts(QUESTION));
  host.approve.mockResolvedValue({ occurrence: RUN });
  openRun();
  await screen.findByText("echo one");
  host.occurrence.mockResolvedValue(
    scripts({ ...QUESTION, fingerprint: "two", content: "echo two" }),
  );

  press("Approve and run");

  expect(
    await screen.findByText("It changed again after you read it."),
  ).toBeVisible();
  expect(screen.getByText("echo two")).toBeVisible();
  expect(screen.queryByText("echo one")).not.toBeInTheDocument();
});

it("comes back to what it shows when the host refuses the approval", async () => {
  host.occurrence.mockResolvedValue(scripts(QUESTION));
  host.approve.mockRejectedValue(new Error("no"));
  openRun();
  await screen.findByText("echo one");

  press("Approve and run");

  await vi.waitFor(() => {
    expect(host.notice).toHaveBeenCalled();
  });
  expect(host.notice.mock.lastCall?.[0]).toBe("HELD.NOT_APPROVED");
  expect(
    await screen.findByText("A script changed since you approved it."),
  ).toBeVisible();
});

it("leaves for the history at once when the run is skipped", async () => {
  host.occurrence.mockResolvedValue(scripts(QUESTION));
  host.skip.mockReturnValue(new Promise(() => undefined));
  const at = openRun();
  await screen.findByText("echo one");

  press("Skip this run");

  await vi.waitFor(() => {
    expect(at.pathname()).toBe(HISTORY);
  });
  await vi.waitFor(() => {
    expect(host.skip).toHaveBeenCalledWith({ id: RUN.id });
  });
});

it.each([
  [
    "a command",
    { reason: "command", commands: ["jq"] },
    "jq is not installed on this Mac.",
    null,
  ],
  [
    "a secret of the flow",
    { reason: "secret", secrets: ["API_KEY"] },
    "API_KEY is missing.",
    "Open Settings",
  ],
  [
    "a secret input",
    { reason: "secret", secrets: ["token"] },
    /^token cannot be read from /u,
    "Edit",
  ],
  [
    "a sign-in",
    { reason: "sign-in", servers: ["notes"] },
    "You are signed out of notes.",
    null,
  ],
  [
    "a model",
    { reason: "model" },
    "The model you use is no longer offered.",
    null,
  ],
  [
    "an error",
    { reason: "error", problem: "The disk is full." },
    "The disk is full.",
    null,
  ],
] as const)(
  "says a run waits for %s, and tries again",
  async (_what, hold, text, remedy) => {
    host.occurrence.mockResolvedValue(held({ ...NO_HOLD, ...hold } as Hold));
    host.approve.mockReturnValue(new Promise(() => undefined));
    openRun();

    expect(await screen.findByText(text, { exact: false })).toBeVisible();
    await vi.waitFor(() => {
      expect(
        screen
          .queryAllByRole("link", { name: /^(?:Open Settings|Edit)$/u })
          .map((link) => link.textContent),
      ).toEqual(remedy === null ? [] : [remedy]);
    });

    press("Try again");

    await vi.waitFor(() => {
      expect(host.approve).toHaveBeenCalledWith({
        id: RUN.id,
        shown: [],
        shownTools: [],
        shownFlowTrusts: [],
      });
    });
  },
);

it("says a run that is gone is no longer here", async () => {
  host.occurrence.mockResolvedValue({
    occurrence: null,
    questions: [],
    tools: [],
    flowTrusts: [],
  });
  openRun();

  expect(await screen.findByText("This run is no longer here")).toBeVisible();
});

it("leads from a run a newer one replaced to the one that waits now", async () => {
  const newer = "00000000-0000-4000-8000-0000000000c9";
  host.runs.mockReturnValue([{ ...RUN, id: newer }]);
  host.occurrence.mockResolvedValue({
    occurrence: { ...RUN, status: "skipped", skipReason: "replaced" },
    questions: [],
    tools: [],
    flowTrusts: [],
  });
  const { pathname } = openRun();

  await vi.waitFor(() => {
    expect(pathname()).toBe(`${HISTORY}/runs/${newer}`);
  });
});

it("is titled by the event that started it, and by its date without one", async () => {
  host.occurrence.mockResolvedValue({
    ...scripts(QUESTION),
    occurrence: { ...RUN, trigger: "event", event: triggerEvent() },
  });
  openRun();

  expect(
    await screen.findByRole("heading", { name: "Refund sent twice on retry" }),
  ).toBeVisible();
  expect(screen.getByRole("navigation")).toHaveTextContent(
    "Refund sent twice on retry",
  );
  expect(screen.queryByText(/2026-12-25/u)).not.toBeInTheDocument();
});
