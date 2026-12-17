import type { FlowRun } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { TooltipProvider } from "~/components/ui/tooltip";
import { FlowStrip } from "~/features/task-work/components/flow-strip";

const TASK_ID = "0190a4c0-0000-7000-8000-000000000001";
const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";
const NEXT_ID = "0190a4c0-0000-7000-9000-000000000002";

const host = vi.hoisted(() => ({
  run: vi.fn<(input: { sessionId: string }) => Promise<FlowRun | null>>(),
  next: vi.fn<
    (input: { sessionId: string; fromStep: number }) => Promise<FlowRun>
  >(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ flow: { run: host.run, next: host.next } });
});

interface RunAt {
  stepIndex: number;
  transition?: "goes-on" | "waits";
  nextSessionId?: string | null;
}

function runAt({
  stepIndex,
  transition = "waits",
  nextSessionId = null,
}: RunAt): FlowRun {
  return {
    runId: "run-1",
    status: "running",
    flowName: "ship",
    steps: [
      { skill: "research", args: null, prompt: "/research", transition },
      {
        skill: "implement",
        args: null,
        prompt: "/implement",
        transition: "waits",
      },
      { skill: "review", args: null, prompt: "/review", transition: "waits" },
    ],
    stepIndex,
    done: stepIndex === 2,
    nextSessionId,
  };
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  host.run.mockReset();
  host.next.mockReset();
  return () => {
    vi.unstubAllGlobals();
  };
});

function renderStrip() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const router = createRouter({
    routeTree: createRootRoute({
      component: () => (
        <QueryClientProvider client={queryClient}>
          <TooltipProvider>
            <FlowStrip taskId={TASK_ID} sessionId={SESSION_ID} offersNextStep />
          </TooltipProvider>
          <ToasterMount />
        </QueryClientProvider>
      ),
    }),
    history: createMemoryHistory({
      initialEntries: [`/tasks/${TASK_ID}/sessions/${SESSION_ID}`],
    }),
  });
  render(<RouterProvider router={router} />);
  return { queryClient, router };
}

it("shows nothing for a session that runs no flow", async () => {
  host.run.mockResolvedValue(null);
  renderStrip();

  await vi.waitFor(() => {
    expect(host.run).toHaveBeenCalledWith({ sessionId: SESSION_ID });
  });
  expect(
    screen.queryByRole("region", { name: "Flow" }),
  ).not.toBeInTheDocument();
});

it("shows the flow, the current step and the next skill on a step that waits", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  renderStrip();

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("/ship");
  expect(strip).toHaveTextContent("Step 1 of 3");
  expect(strip).not.toHaveTextContent("Goes on by itself");
  expect(
    screen.getByRole("button", { name: "Next step: /implement" }),
  ).toBeInTheDocument();
});

it("says a step goes on by itself, and still offers Next step", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0, transition: "goes-on" }));
  renderStrip();

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("Step 1 of 3");
  expect(strip).toHaveTextContent("Goes on by itself");
  expect(
    screen.getByRole("button", { name: "Next step: /implement" }),
  ).toBeInTheDocument();
});

it("starts the next step with Next step and follows it to the session of that step", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  host.next.mockResolvedValue(
    runAt({ stepIndex: 0, transition: "waits", nextSessionId: NEXT_ID }),
  );
  const { router } = renderStrip();

  fireEvent.click(
    await screen.findByRole("button", { name: "Next step: /implement" }),
  );

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${NEXT_ID}`,
    );
  });
  expect(host.next).toHaveBeenCalledExactlyOnceWith({
    sessionId: SESSION_ID,
    fromStep: 0,
  });
});

it("follows a step that goes on by itself to the session of the next step", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0, transition: "goes-on" }));
  const { queryClient, router } = renderStrip();
  await screen.findByRole("button", { name: "Next step: /implement" });

  host.run.mockResolvedValue(
    runAt({ stepIndex: 0, transition: "goes-on", nextSessionId: NEXT_ID }),
  );
  await queryClient.invalidateQueries();

  await vi.waitFor(() => {
    expect(router.state.location.pathname).toBe(
      `/tasks/${TASK_ID}/sessions/${NEXT_ID}`,
    );
  });
});

it("shows the session of a step already ended with a link to the next step's session, and stays on it", async () => {
  host.run.mockResolvedValue(
    runAt({ stepIndex: 0, transition: "waits", nextSessionId: NEXT_ID }),
  );
  const { router } = renderStrip();

  const link = await screen.findByRole("link", {
    name: "Open step 2: /implement",
  });
  expect(link).toHaveAttribute("href", `/tasks/${TASK_ID}/sessions/${NEXT_ID}`);
  expect(screen.getByRole("region", { name: "Flow" })).toHaveTextContent(
    "Step 1 of 3",
  );
  expect(
    screen.queryByRole("button", { name: /Next step/u }),
  ).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe(
    `/tasks/${TASK_ID}/sessions/${SESSION_ID}`,
  );
});

it("shows Done in place of the count and the button on the last step", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 2 }));
  renderStrip();

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("Done");
  expect(strip).not.toHaveTextContent("Step 3 of 3");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("says the next step could not start when the host refuses it", async () => {
  host.run.mockResolvedValue(runAt({ stepIndex: 0 }));
  host.next.mockRejectedValue(new Error("refused"));
  renderStrip();

  fireEvent.click(
    await screen.findByRole("button", { name: "Next step: /implement" }),
  );

  expect(
    await screen.findByText("The next step could not start."),
  ).toBeInTheDocument();
  expect(screen.getByRole("region", { name: "Flow" })).toHaveTextContent(
    "Step 1 of 3",
  );
});

function argsRun(nextSessionId: string | null = null): FlowRun {
  return {
    runId: "run-1",
    status: "running",
    flowName: "rpi-flow",
    steps: [
      {
        skill: "rpi",
        args: "create-research-questions flow: design-discussion. $ARGUMENTS",
        prompt:
          "/rpi create-research-questions flow: design-discussion. TECH-1234 add X",
        transition: "goes-on",
      },
      {
        skill: "rpi",
        args: "create-research-questions flow: design-discussion. $ARGUMENTS",
        prompt:
          "/rpi create-research-questions flow: design-discussion. TECH-1234 add X",
        transition: "goes-on",
      },
      {
        skill: "rpi",
        args: "create-research",
        prompt: "/rpi create-research",
        transition: "goes-on",
      },
    ],
    stepIndex: 1,
    done: false,
    nextSessionId,
  };
}

it("names the next step by its skill and its args, so steps of one skill read apart", async () => {
  host.run.mockResolvedValue(argsRun());
  renderStrip();

  expect(
    await screen.findByRole("button", {
      name: "Next step: /rpi create-research",
    }),
  ).toBeInTheDocument();
});

it("cuts a long args with an ellipsis, and gives the full prompt in a tooltip", async () => {
  const run = argsRun();
  host.run.mockResolvedValue({ ...run, stepIndex: 0 });
  renderStrip();

  const next = await screen.findByRole("button", {
    name: "Next step: /rpi create-research-questions flow: design-…",
  });
  act(() => {
    next.focus();
  });
  expect(await screen.findByRole("tooltip")).toHaveTextContent(
    "/rpi create-research-questions flow: design-discussion. TECH-1234 add X",
  );
});

it("shows $ARGUMENTS as an ellipsis in a short args", async () => {
  const run = argsRun();
  host.run.mockResolvedValue({
    ...run,
    stepIndex: 0,
    nextSessionId: NEXT_ID,
    steps: run.steps.map((step, index) =>
      index === 1 ? { ...step, args: "scope $ARGUMENTS" } : step,
    ),
  });
  renderStrip();

  expect(
    await screen.findByRole("link", { name: "Open step 2: /rpi scope …" }),
  ).toBeInTheDocument();
});
