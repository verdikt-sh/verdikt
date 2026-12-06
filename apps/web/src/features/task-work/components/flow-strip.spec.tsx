import type { FlowRun } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { FlowStrip } from "~/features/task-work/components/flow-strip";

const SESSION_ID = "0190a4c0-0000-7000-9000-000000000001";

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

function runAt(
  stepIndex: number,
  transition: "goes-on" | "waits" = "waits",
): FlowRun {
  return {
    flowName: "ship",
    steps: [
      { skill: "research", transition },
      { skill: "implement", transition: "waits" },
      { skill: "review", transition: "waits" },
    ],
    stepIndex,
    done: stepIndex === 2,
  };
}

beforeEach(() => {
  host.run.mockReset();
  host.next.mockReset();
});

function renderStrip() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <FlowStrip sessionId={SESSION_ID} offersNextStep />
      <ToasterMount />
    </QueryClientProvider>,
  );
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
  host.run.mockResolvedValue(runAt(0));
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
  host.run.mockResolvedValue(runAt(0, "goes-on"));
  renderStrip();

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("Step 1 of 3");
  expect(strip).toHaveTextContent("Goes on by itself");
  expect(
    screen.getByRole("button", { name: "Next step: /implement" }),
  ).toBeInTheDocument();
});

it("starts the next step with Next step and shows it", async () => {
  host.run.mockResolvedValue(runAt(0));
  host.next.mockResolvedValue(runAt(1));
  renderStrip();

  fireEvent.click(
    await screen.findByRole("button", { name: "Next step: /implement" }),
  );

  expect(
    await screen.findByRole("button", { name: "Next step: /review" }),
  ).toBeInTheDocument();
  expect(host.next).toHaveBeenCalledExactlyOnceWith({
    sessionId: SESSION_ID,
    fromStep: 0,
  });
  expect(screen.getByRole("region", { name: "Flow" })).toHaveTextContent(
    "Step 2 of 3",
  );
});

it("shows Done in place of the count and the button on the last step", async () => {
  host.run.mockResolvedValue(runAt(2));
  renderStrip();

  const strip = await screen.findByRole("region", { name: "Flow" });
  expect(strip).toHaveTextContent("Done");
  expect(strip).not.toHaveTextContent("Step 3 of 3");
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

it("says the next step could not start when the host refuses it", async () => {
  host.run.mockResolvedValue(runAt(0));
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
