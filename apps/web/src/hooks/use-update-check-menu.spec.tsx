import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { useUpdateCheckMenu } from "~/hooks/use-update-check-menu";
import { newerReleaseQuery } from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  listeners: new Set<() => void>(),
  checkNow: vi.fn(() =>
    Promise.resolve({
      status: "newer" as const,
      release: {
        version: "0.5.0",
        url: "https://github.com/verdikt-sh/verdikt/releases/tag/v0.5.0",
        breaking: { changes: [], isComplete: true },
      },
    }),
  ),
  navigate: vi.fn(() => Promise.resolve()),
}));

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<object>()),
  useNavigate: () => host.navigate,
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost(
    { release: { checkNow: host.checkNow } },
    {
      onUpdateCheck: (listener) => {
        host.listeners.add(listener);
        return () => {
          host.listeners.delete(listener);
        };
      },
    },
  );
});

it("opens About and checks for updates now when the app menu asks", async () => {
  const queryClient = new QueryClient();
  renderHook(() => useUpdateCheckMenu(), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });

  act(() => {
    for (const listener of host.listeners) {
      listener();
    }
  });

  expect(host.navigate).toHaveBeenCalledWith({ to: "/settings/general" });
  await waitFor(() => {
    expect(queryClient.getQueryData(newerReleaseQuery().queryKey)).toEqual({
      version: "0.5.0",
      url: "https://github.com/verdikt-sh/verdikt/releases/tag/v0.5.0",
      breaking: { changes: [], isComplete: true },
    });
  });
  expect(host.checkNow).toHaveBeenCalledOnce();
});
