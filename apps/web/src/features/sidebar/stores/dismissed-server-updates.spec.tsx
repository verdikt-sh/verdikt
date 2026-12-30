import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const KEY = "verdikt:dismissed-server-updates";

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

it("reads what an earlier version of the app stored, and writes it the same way", async () => {
  localStorage.setItem(KEY, '{"northwind":"0.9.0"}');
  const { useDismissedServerUpdates, useDismissedServerUpdatesActions } =
    await import("~/features/sidebar/stores/dismissed-server-updates");
  const { result } = renderHook(() => ({
    dismissed: useDismissedServerUpdates(),
    actions: useDismissedServerUpdatesActions(),
  }));

  expect(result.current.dismissed).toEqual({ northwind: "0.9.0" });
  act(() => {
    result.current.actions.dismiss("contoso", "0.9.1");
  });

  expect(localStorage.getItem(KEY)).toBe(
    '{"northwind":"0.9.0","contoso":"0.9.1"}',
  );
});
