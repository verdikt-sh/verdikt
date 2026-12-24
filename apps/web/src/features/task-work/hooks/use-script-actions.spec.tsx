import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { useScriptActions } from "~/features/task-work/hooks/use-script-actions";

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    script: { stop: () => new Promise(() => undefined) },
  });
});

const queryClient = new QueryClient();

it("shows a stop under way on the task it was asked for, and not on another one", async () => {
  const { result, rerender } = renderHook(
    ({ taskId }) => useScriptActions(taskId, "launch"),
    {
      initialProps: { taskId: "first" },
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      ),
    },
  );

  act(() => {
    result.current.stop();
  });
  await vi.waitFor(() => {
    expect(result.current.stopping).toBe(true);
  });
  rerender({ taskId: "second" });

  expect(result.current.stopping).toBe(false);
});
