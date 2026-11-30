import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { AgentInstructionContainer } from "~/features/settings/agent-instruction.container";

const host = vi.hoisted(() => ({
  agentInstruction: vi.fn<() => Promise<{ text: string }>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ session: { agentInstruction: host.agentInstruction } });
});

const TEXT = [
  "You are running inside Verdikt, in the worktree of one task.",
  "",
  "- Fence Markdown that contains fences with four backticks.",
].join("\n");

beforeEach(() => {
  host.agentInstruction.mockReset();
});

function openAgents(): void {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <AgentInstructionContainer />
    </QueryClientProvider>,
  );
}

it("shows the text the host gives every session, whole and read only, under its heading", async () => {
  host.agentInstruction.mockResolvedValue({ text: TEXT });

  openAgents();

  expect(
    screen.getByRole("heading", { level: 1, name: "Text given to agents" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      "Verdikt adds this text to every session. It survives compaction, and your skills and settings stay untouched.",
    ),
  ).toBeInTheDocument();
  const text = await screen.findByText(/^You are running inside Verdikt/u);
  expect(text.tagName).toBe("PRE");
  expect(text).toHaveTextContent(TEXT, { normalizeWhitespace: false });
  expect(screen.getByText("Read only.")).toBeInTheDocument();
  expect(host.agentInstruction).toHaveBeenCalledTimes(1);
});

it("shows it is loading until the host answers", () => {
  host.agentInstruction.mockReturnValue(new Promise(() => undefined));

  openAgents();

  expect(screen.getByRole("status")).toBeInTheDocument();
  expect(screen.queryByText("Read only.")).not.toBeInTheDocument();
});

it("says the text could not be loaded when the host refuses", async () => {
  host.agentInstruction.mockRejectedValue(new Error("down"));

  openAgents();

  expect(
    await screen.findByText("The text could not be loaded."),
  ).toBeInTheDocument();
  expect(screen.queryByText("Read only.")).not.toBeInTheDocument();
  expect(screen.queryByText(/down/u)).not.toBeInTheDocument();
});
