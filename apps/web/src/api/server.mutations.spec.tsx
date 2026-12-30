import {
  QueryClient,
  QueryClientProvider,
  type QueryKey,
} from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { NORTHWIND_ID } from "~/__tests__/server-state";
import { useShowOrganisation } from "~/api/server.mutations";
import {
  memberDocumentPathQuery,
  memberTaskQuery,
  pickUpRepoQuery,
  serverQuery,
} from "~/lib/host-queries";

const host = vi.hoisted(() => ({
  set: vi.fn<() => Promise<null>>(),
}));

vi.mock("~/lib/host", async () =>
  (await import("~/__tests__/fake-host")).fakeHost({
    preference: { set: () => host.set() },
  }),
);

const ACME = "0193f5a0-7c1e-7a00-8000-0000000000ac";

beforeEach(() => {
  host.set.mockReset();
});

function showingNorthwind() {
  const queryClient = new QueryClient();
  queryClient.setQueryData(serverQuery().queryKey, {
    connections: [],
    shown: NORTHWIND_ID,
  });
  const read: readonly QueryKey[] = [
    memberTaskQuery("t1", NORTHWIND_ID).queryKey,
    memberDocumentPathQuery({ taskId: "t1", path: "plan.md" }).queryKey,
    pickUpRepoQuery("t1").queryKey,
  ];
  for (const queryKey of read) {
    queryClient.setQueryData(queryKey, { from: "Northwind" });
  }
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useShowOrganisation(), { wrapper });
  return { queryClient, read, show: result.current };
}

it("forgets what the team of the organisation left was read for, once the host shows the next one", async () => {
  const shown = Promise.withResolvers<null>();
  host.set.mockReturnValue(shown.promise);
  const { queryClient, read, show } = showingNorthwind();

  act(() => {
    show(ACME);
  });
  await act(async () => {
    shown.resolve(null);
    await Promise.resolve();
  });

  for (const queryKey of read) {
    expect(queryClient.getQueryData(queryKey)).toBeUndefined();
  }
});

it("forgets them too when the host could not keep the organisation shown", async () => {
  host.set.mockRejectedValue(new Error("The host is gone"));
  const { queryClient, read, show } = showingNorthwind();

  await act(async () => {
    show(null);
    await Promise.resolve();
  });

  for (const queryKey of read) {
    expect(queryClient.getQueryData(queryKey)).toBeUndefined();
  }
});
