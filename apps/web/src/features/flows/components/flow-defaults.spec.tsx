import type { AgentModels, FlowDetail, Preferences } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { preferencesShowing } from "~/__tests__/server-state";
import { FlowDefaults } from "~/features/flows/components/flow-defaults";

const host = vi.hoisted(() => ({
  found: [] as string[],
  defaultAgent: null as string | null,
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    preference: {
      get: () =>
        Promise.resolve<Preferences>({
          ...preferencesShowing(null),
          model: "opus",
          effort: "high",
          permissionMode: "own",
          defaultAgent: host.defaultAgent,
        }),
    },
    agentProvider: {
      find: ({ agent }) =>
        Promise.resolve({
          installation: host.found.includes(agent)
            ? { path: `/usr/local/bin/${agent}`, version: "1.0.0" }
            : null,
        }),
      models: ({ agent }) => Promise.resolve(MODELS[agent] ?? NO_MODELS),
    },
  });
});

const NO_MODELS: AgentModels = { complete: true, hooksOff: false, models: [] };

const MODELS: Record<string, AgentModels> = {
  claude: {
    ...NO_MODELS,
    models: [
      {
        value: "opus",
        displayName: "Opus",
        description: null,
        effortLevels: ["low", "medium", "high"],
        supportsFastMode: false,
        isDefault: false,
        disabled: false,
        version: null,
        older: false,
        resolvedModel: null,
      },
    ],
  },
  codex: {
    ...NO_MODELS,
    models: [
      {
        value: "gpt-6",
        displayName: "GPT-6",
        description: null,
        effortLevels: ["low", "medium", "high"],
        supportsFastMode: false,
        isDefault: false,
        disabled: false,
        version: null,
        older: false,
        resolvedModel: null,
      },
    ],
  },
};

const NO_DEFAULTS: FlowDetail["defaults"] = {
  model: null,
  effort: null,
  permissions: null,
  trustTools: false,
};

beforeEach(() => {
  host.found = ["claude", "codex"];
  host.defaultAgent = null;
});

async function linesOf(
  agents: FlowDetail["agents"],
  defaults: Partial<FlowDetail["defaults"]> = {},
): Promise<(string | null)[]> {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FlowDefaults
        flow={{ agents, defaults: { ...NO_DEFAULTS, ...defaults } }}
      />
    </QueryClientProvider>,
  );
  const list = await screen.findByRole("list", {
    name: "Default for every step",
  });
  await new Promise((resolve) => setTimeout(resolve, 30));
  return within(list)
    .getAllByRole("listitem")
    .map((line) => line.textContent);
}

it("gives a line to each agent the flow uses, and says which one plays the steps that name none", async () => {
  expect(await linesOf([null, "codex"], { model: "opus" })).toEqual([
    expect.stringMatching(
      /^Claude Code.*Opus · High · .*Plays the steps that name no agent$/u,
    ),
    expect.stringMatching(/^Codex.*Default model/u),
  ]);
});

it("shows the default agent of the device, never the model of another one", async () => {
  host.defaultAgent = "codex";

  const [line, ...others] = await linesOf([null], { model: "opus" });

  expect(others).toEqual([]);
  expect(line).toMatch(/^Codex.*Default model/u);
  expect(line).not.toContain("Opus");
});

it("names only the agent found when it is the only one", async () => {
  host.found = ["codex"];

  const [line] = await linesOf([null]);

  expect(line).toMatch(/^Codex/u);
  expect(line).not.toContain("Plays the steps");
});

it("says a named agent is not on this device", async () => {
  host.found = ["claude"];

  const lines = await linesOf([null, "codex"]);

  expect(lines[1]).toMatch(/^Codex.*Not found on this device$/u);
});
