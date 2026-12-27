import type { ToolGroups } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { toolGroups, toolRepoId, toolSummary } from "~/__tests__/tools";
import { useRemoveTool } from "~/api/tool.mutations";
import { useToolCatalogFeed, useToolGroups } from "~/api/tool.queries";

const host = vi.hoisted(() => ({
  groups: vi.fn<() => Promise<ToolGroups>>(),
  watchCatalog: vi.fn<() => Promise<AsyncGenerator<Record<string, never>>>>(),
  remove: vi.fn<(input: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    tool: {
      groups: () => host.groups(),
      watchCatalog: () => host.watchCatalog() as never,
      remove: (input) => host.remove(input),
    },
  });
});

const NOTES = toolSummary({ name: "notes" });

const DEPLOY = toolSummary({ name: "deploy" });

const DELETION = {
  repoId: toolRepoId("platform"),
  name: "notes",
  file: NOTES.file,
};

beforeEach(() => {
  for (const mock of Object.values(host)) mock.mockReset();
  host.watchCatalog.mockReturnValue(new Promise(() => undefined));
});

function wrapper({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

function namesOf(groups: ToolGroups | null): string[] | undefined {
  return groups?.groups.flatMap(({ tools }) => tools.map(({ name }) => name));
}

it("reads the tools again when the host says their files changed", async () => {
  const change = Promise.withResolvers<Record<string, never>>();
  async function* changes() {
    yield await change.promise;
    await new Promise(() => undefined);
  }
  host.watchCatalog.mockResolvedValue(changes());
  host.groups.mockResolvedValue(toolGroups({ platform: [NOTES] }));
  const { result } = renderHook(
    () => {
      useToolCatalogFeed();
      return useToolGroups().groups;
    },
    { wrapper },
  );
  await waitFor(() => {
    expect(namesOf(result.current)).toEqual(["notes"]);
  });

  host.groups.mockResolvedValue(toolGroups({ platform: [NOTES, DEPLOY] }));
  act(() => {
    change.resolve({});
  });

  await waitFor(() => {
    expect(namesOf(result.current)).toEqual(["notes", "deploy"]);
  });
});

function renderRemoval() {
  return renderHook(
    () => ({ groups: useToolGroups().groups, remove: useRemoveTool() }),
    { wrapper },
  );
}

it("takes a deleted tool off the list at once, and puts it back when the host refuses", async () => {
  host.groups.mockResolvedValue(
    toolGroups({ platform: [NOTES, DEPLOY], website: [NOTES] }),
  );
  const answer = Promise.withResolvers<null>();
  host.remove.mockReturnValue(answer.promise);
  const { result } = renderRemoval();
  await waitFor(() => {
    expect(result.current.groups).not.toBeNull();
  });

  act(() => {
    result.current.remove.mutate(DELETION);
  });

  await waitFor(() => {
    expect(namesOf(result.current.groups)).toEqual(["deploy", "notes"]);
  });
  act(() => {
    answer.reject(new Error("refused"));
  });
  await waitFor(() => {
    expect(namesOf(result.current.groups)).toEqual([
      "notes",
      "deploy",
      "notes",
    ]);
  });
});

it("keeps a name two files share, since the other file is still a tool", async () => {
  const twice = toolSummary({
    name: "notes",
    problem: {
      reason: "Two files make the same tool.",
      line: null,
      files: [".verdikt/tools/notes.sh", ".verdikt/tools/notes.py"],
    },
  });
  host.groups.mockResolvedValue(toolGroups({ platform: [twice] }));
  host.remove.mockReturnValue(new Promise(() => undefined));
  const { result } = renderRemoval();
  await waitFor(() => {
    expect(result.current.groups).not.toBeNull();
  });

  act(() => {
    result.current.remove.mutate(DELETION);
  });

  await waitFor(() => {
    expect(host.remove).toHaveBeenCalledWith(DELETION);
  });
  expect(namesOf(result.current.groups)).toEqual(["notes"]);
});
