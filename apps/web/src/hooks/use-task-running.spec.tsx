import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import type * as TaskRunningHooks from "~/hooks/use-task-running";

let hooks: typeof TaskRunningHooks;

const ONE = "0190a4c0-0000-7000-8000-000000000001";
const TWO = "0190a4c0-0000-7000-8000-000000000002";

beforeEach(async () => {
  vi.resetModules();
  hooks = await import("~/hooks/use-task-running");
});

it("has no reading before the first batch, then keeps the latest reading of each task across batches", () => {
  const { result: actions } = renderHook(() => hooks.useTaskRunningActions());
  const { result: one } = renderHook(() => hooks.useTaskRunning(ONE));
  const { result: two } = renderHook(() => hooks.useTaskRunning(TWO));

  expect(one.current).toBeUndefined();

  act(() => {
    actions.current.apply([
      { taskId: ONE, running: "running" },
      { taskId: TWO, running: "stopped" },
    ]);
  });
  act(() => {
    actions.current.apply([{ taskId: ONE, running: "ready" }]);
  });

  expect(one.current).toBe("ready");
  expect(two.current).toBe("stopped");
});
