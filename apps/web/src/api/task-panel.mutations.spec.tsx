import { act, renderHook } from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  expect,
  it,
  type MockInstance,
  vi,
} from "vitest";

import type * as Mutations from "~/api/task-panel.mutations";
import type * as TaskPanels from "~/lib/task-panels";

const host = vi.hoisted(() => ({
  keep: vi.fn<(input: unknown) => Promise<unknown>>(),
}));

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    taskPanel: { keep: (input: unknown) => host.keep(input) },
  };
  return { orpc: createTanstackQueryUtils(client as never) };
});

const ONE = "0190a4c0-0000-7000-8000-000000000001";
const PLAN = ".verdikt/tasks/fix-the-login/plan.md";
const NOTES = ".verdikt/tasks/fix-the-login/notes.md";

let logged: MockInstance<typeof console.error>;
let useKeepTaskPanels: typeof Mutations.useKeepTaskPanels;
let memory: typeof TaskPanels;

function sentTabs(): unknown[] {
  return host.keep.mock.calls.map(([input]) =>
    Reflect.get(input as object, "active"),
  );
}

beforeEach(async () => {
  localStorage.clear();
  vi.useFakeTimers();
  vi.resetModules();
  memory = await import("~/lib/task-panels");
  ({ useKeepTaskPanels } = await import("~/api/task-panel.mutations"));
  host.keep.mockReset();
  host.keep.mockResolvedValue(null);
  logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  logged.mockRestore();
  vi.useRealTimers();
});

it("sends the panel of a task to the host a moment after its last change, once", async () => {
  renderHook(() => {
    useKeepTaskPanels();
  });

  memory.rememberPanel(ONE, { tabs: [PLAN], doc: PLAN });
  memory.rememberPanel(ONE, { tabs: [PLAN, NOTES], doc: NOTES });
  expect(host.keep).not.toHaveBeenCalled();
  await act(() => vi.advanceTimersByTimeAsync(400));

  expect(sentTabs()).toEqual([NOTES]);
  expect(memory.unsentTaskPanels()).toEqual([]);

  await act(() => vi.advanceTimersByTimeAsync(400));
  expect(host.keep).toHaveBeenCalledTimes(1);
});

it("sends at start the panels the page kept and the host never got", async () => {
  memory.rememberPanel(ONE, { tabs: [PLAN], doc: PLAN });

  renderHook(() => {
    useKeepTaskPanels();
  });
  await act(() => vi.advanceTimersByTimeAsync(400));

  expect(sentTabs()).toEqual([PLAN]);
});

it("logs a panel the host could not keep, throws nothing, and sends it again on the next change", async () => {
  host.keep.mockRejectedValueOnce(new Error("host gone"));
  renderHook(() => {
    useKeepTaskPanels();
  });

  memory.rememberPanel(ONE, { tabs: [PLAN], doc: PLAN });
  await act(() => vi.advanceTimersByTimeAsync(400));

  expect(logged).toHaveBeenCalledWith(
    "Verdikt could not keep the panel of a task.",
    expect.any(Error),
  );
  expect(memory.unsentTaskPanels()).toHaveLength(1);

  memory.rememberPanel(ONE, { tabs: [PLAN, NOTES], doc: NOTES });
  await act(() => vi.advanceTimersByTimeAsync(400));
  expect(sentTabs()).toEqual([PLAN, NOTES]);
  expect(memory.unsentTaskPanels()).toEqual([]);
});

it("stops sending once unmounted", async () => {
  const { unmount } = renderHook(() => {
    useKeepTaskPanels();
  });
  unmount();

  memory.rememberPanel(ONE, { tabs: [PLAN], doc: PLAN });
  await act(() => vi.advanceTimersByTimeAsync(400));

  expect(host.keep).not.toHaveBeenCalled();
});
