import type { FlowDetail, Preferences } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { preferencesShowing } from "~/__tests__/server-state";
import { FlowModelNote } from "~/components/app-shell/flow-model-note";

const host = vi.hoisted(() => ({ found: [] as string[] }));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    preference: {
      get: () => Promise.resolve<Preferences>(preferencesShowing(null)),
    },
    agentProvider: {
      find: ({ agent }) =>
        Promise.resolve({
          installation: host.found.includes(agent)
            ? { path: `/usr/local/bin/${agent}`, version: "1.0.0" }
            : null,
        }),
      models: () =>
        Promise.resolve({ complete: true, hooksOff: false, models: [] }),
    },
  });
});

const FLOW: Pick<FlowDetail, "modelsAsked"> = { modelsAsked: ["opus"] };

beforeEach(() => {
  host.found = ["codex"];
});

function show(
  flow = FLOW,
  played: { agent: string; model: string } | null = null,
): void {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FlowModelNote flow={flow} played={played} />
    </QueryClientProvider>,
  );
}

it("says before the launch that the agent playing the flow lacks the model it asks for", async () => {
  show();

  expect(
    await screen.findByText(
      "This flow asks for opus, which Codex does not have. It runs with its default model instead.",
    ),
  ).toBeVisible();
});

it("says nothing when the agent that plays has the model", async () => {
  show(FLOW, { agent: "claude", model: "default" });

  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("names every model left out, and only those", async () => {
  show({ modelsAsked: ["opus", "gpt-5.5", "sonnet"] });

  expect(
    await screen.findByText(/asks for opus and sonnet, which Codex/u),
  ).toBeVisible();
});
