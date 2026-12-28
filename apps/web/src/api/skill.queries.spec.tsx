import type { SkillList } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { useSkills } from "~/api/skill.queries";
import { skillListQuery } from "~/lib/host-queries";
import { AT_DEFAULT } from "~/lib/start-ask";

const host = vi.hoisted(() => ({
  list: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = { skill: { list: (input: unknown) => host.list(input) } };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const REPO_ID = "0190a4c0-0000-7000-8000-0000000000aa";
const CLAUDE_ASK = { ...AT_DEFAULT, agent: "claude" };
const TDD: SkillList = {
  skills: [{ name: "tdd", description: "Red.", level: "project" }],
  outranked: [],
  folders: { project: [], personal: [] },
};

beforeEach(() => {
  host.list.mockReset();
});

function newClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function render(
  queryClient: QueryClient,
  {
    repoId = REPO_ID,
    agent = "claude",
  }: { repoId?: string | null; agent?: string } = {},
) {
  return renderHook(() => useSkills(repoId, { ...AT_DEFAULT, agent }), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

it("asks nothing and lists no skill without a repo", async () => {
  const { result } = render(newClient(), { repoId: null });

  act(() => {
    result.current.reread();
  });

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(host.list).not.toHaveBeenCalled();
  expect(result.current.skills).toEqual([]);
});

it("lists the skills already loaded for the repo without asking again", async () => {
  const queryClient = newClient();
  queryClient.setQueryData(skillListQuery(REPO_ID, CLAUDE_ASK).queryKey, TDD);

  const { result } = render(queryClient);

  expect(result.current.skills).toEqual(TDD.skills);
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(host.list).not.toHaveBeenCalled();
});

it("reads the skills again when asked, and keeps the old ones until they answer", async () => {
  const queryClient = newClient();
  queryClient.setQueryData(skillListQuery(REPO_ID, CLAUDE_ASK).queryKey, TDD);
  const { result } = render(queryClient);
  host.list.mockResolvedValue({
    skills: [
      ...TDD.skills,
      { name: "deploy", description: null, level: "project" },
    ],
    outranked: [],
    folders: { project: [], personal: [] },
  });

  act(() => {
    result.current.reread();
  });

  expect(result.current.skills).toEqual(TDD.skills);
  expect(host.list).toHaveBeenCalledWith({
    repoId: REPO_ID,
    agent: "claude",
    startRef: null,
    taskId: null,
  });
  await waitFor(() => {
    expect(result.current.skills.map((skill) => skill.name)).toEqual([
      "tdd",
      "deploy",
    ]);
  });
});

it("lists no skill when the read fails, and does not read again on mount", async () => {
  const queryClient = newClient();
  host.list.mockRejectedValue(new Error("lost"));
  await queryClient
    .query(skillListQuery(REPO_ID, CLAUDE_ASK))
    .catch(() => null);
  host.list.mockClear();

  const { result } = render(queryClient);

  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(result.current).toMatchObject({
    skills: [],
    loading: false,
    failed: true,
  });
  expect(host.list).not.toHaveBeenCalled();
});

it("never shows the skills of one agent for another", () => {
  const queryClient = newClient();
  queryClient.setQueryData(skillListQuery(REPO_ID, CLAUDE_ASK).queryKey, TDD);
  host.list.mockReturnValue(new Promise(() => undefined));

  const { result } = render(queryClient, { agent: "codex" });

  expect(result.current).toMatchObject({ skills: [], loading: true });
  expect(host.list).toHaveBeenCalledWith({
    repoId: REPO_ID,
    agent: "codex",
    startRef: null,
    taskId: null,
  });
});
