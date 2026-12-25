import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitForElementToBeRemoved,
} from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { AppearanceContainer } from "~/features/settings/appearance.container";

const host = vi.hoisted(() => ({
  set: vi.fn<(choice: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    preference: {
      get: () =>
        Promise.resolve({
          theme: "system",
          firstLaunch: "done",
          lastRepo: null,
          model: "opus",
          effort: "high",
          permissionMode: "own",
          fastMode: false,
          notifyReplyFinished: true,
          notifyNeedsYou: true,
          notifyFlows: true,
          notifyComments: true,
          notifyStorage: true,
          notificationSound: true,
          reportWriter: "claude",
          reportPostsWithGh: true,
          reportAttachesActions: true,
          shortcuts: {},
          currentOrganisation: null,
        }),
      set: host.set,
    },
  });
});

beforeEach(() => {
  host.set.mockReset();
});

function renderAppearance() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <AppearanceContainer />
      <ToasterMount />
    </QueryClientProvider>,
  );
}

it("says a refused theme was not saved, puts the theme back, and saves it again on Try again", async () => {
  host.set.mockRejectedValueOnce(new Error("refused"));
  host.set.mockResolvedValueOnce(null);
  renderAppearance();

  fireEvent.click(await screen.findByRole("radio", { name: "Dark" }));

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "System" })).toBeChecked();

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledTimes(2);
  });
  expect(host.set).toHaveBeenLastCalledWith({ name: "theme", value: "dark" });
  await waitForElementToBeRemoved(() =>
    screen.queryByText("Couldn't save your change"),
  );
});

it("says nothing when the theme is saved", async () => {
  host.set.mockResolvedValue(null);
  renderAppearance();

  fireEvent.click(await screen.findByRole("radio", { name: "Light" }));

  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledOnce();
  });
  expect(
    screen.queryByText("Couldn't save your change"),
  ).not.toBeInTheDocument();
});
