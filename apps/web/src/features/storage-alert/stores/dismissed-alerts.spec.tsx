import { act, renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const KEY = "verdikt:dismissed-storage-alerts";

beforeEach(() => {
  localStorage.clear();
  vi.resetModules();
});

it("reads what an earlier version of the app stored, and writes it the same way", async () => {
  localStorage.setItem(KEY, '{"northwind":"2026-12-01T10:00:00.000Z"}');
  const { useDismissedAlerts, useDismissedAlertsActions } =
    await import("~/features/storage-alert/stores/dismissed-alerts");
  const { result } = renderHook(() => ({
    dismissed: useDismissedAlerts(),
    actions: useDismissedAlertsActions(),
  }));

  expect(result.current.dismissed).toEqual({
    northwind: "2026-12-01T10:00:00.000Z",
  });
  act(() => {
    result.current.actions.dismiss("contoso", "2026-12-02T10:00:00.000Z");
  });

  expect(localStorage.getItem(KEY)).toBe(
    '{"northwind":"2026-12-01T10:00:00.000Z","contoso":"2026-12-02T10:00:00.000Z"}',
  );
});
