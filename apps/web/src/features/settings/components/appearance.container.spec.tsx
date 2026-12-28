import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitForElementToBeRemoved,
  within,
} from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { AppearanceContainer } from "~/features/settings/appearance.container";

const host = vi.hoisted(() => ({
  theme: "system" as "system" | "light",
  set: vi.fn<(choice: unknown) => Promise<null>>(),
  pickTheme: vi.fn<(pick: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    preference: {
      get: () =>
        Promise.resolve({
          theme: host.theme,
          lightTheme: "light",
          darkTheme: "dark",
          firstLaunch: "done",
          lastRepo: null,
          model: "opus",
          effort: "high",
          permissionMode: "own",
          fastMode: false,
          agent: null,
          defaultAgent: null,
          agentChoices: {},
          notifyReplyFinished: true,
          notifyNeedsYou: true,
          notifyFlows: true,
          notifyComments: true,
          notifyStorage: true,
          notificationSound: true,
          reportWriter: "agent",
          reportPostsWithGh: true,
          reportAttachesActions: true,
          shortcuts: {},
          currentOrganisation: null,
        }),
      set: host.set,
      pickTheme: host.pickTheme,
    },
  });
});

beforeEach(() => {
  host.set.mockReset();
  host.pickTheme.mockReset();
  host.theme = "system";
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

function sampleTheme(attribute: string) {
  return screen
    .getByTestId("theme-sample")
    .innerHTML.match(new RegExp(`${attribute}="([^"]+)"`, "u"))?.[1];
}

it("offers the mode as one group of radios, moved with the arrows", async () => {
  host.set.mockResolvedValue(null);
  renderAppearance();
  const group = await screen.findByRole("radiogroup", { name: "Mode" });
  const system = within(group).getByRole("radio", { name: "System" });
  expect(system).toBeChecked();
  system.focus();

  fireEvent.keyDown(system, { key: "ArrowRight" });

  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledWith({ name: "theme", value: "light" });
  });
  expect(within(group).getByRole("radio", { name: "Light" })).toHaveFocus();
});

it("shows a dark theme in use at once and keeps the mode while it follows the system", async () => {
  host.pickTheme.mockReturnValue(new Promise(() => undefined));
  renderAppearance();

  fireEvent.click(await screen.findByRole("button", { name: "Nord" }));

  expect(
    await screen.findByRole("button", { name: "Nord", pressed: true }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Light", pressed: true }),
  ).toBeVisible();
  expect(screen.getByRole("radio", { name: "System" })).toBeChecked();
  expect(host.pickTheme.mock.calls).toEqual([[{ theme: "nord" }]]);
});

it("moves to the mode of a theme the current mode never shows", async () => {
  host.theme = "light";
  host.pickTheme.mockReturnValue(new Promise(() => undefined));
  renderAppearance();

  fireEvent.click(await screen.findByRole("button", { name: "Nord" }));

  expect(
    await screen.findByRole("button", { name: "Nord", pressed: true }),
  ).toBeVisible();
  expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
  expect(host.set).not.toHaveBeenCalled();
});

it("puts the theme and the mode back together when a pick is refused, and Try again picks both again", async () => {
  host.theme = "light";
  host.pickTheme.mockRejectedValueOnce(new Error("refused"));
  host.pickTheme.mockReturnValueOnce(new Promise(() => undefined));
  renderAppearance();

  fireEvent.click(await screen.findByRole("button", { name: "Nord" }));

  expect(await screen.findAllByText("Couldn't save your change")).toHaveLength(
    1,
  );
  expect(screen.getByRole("radio", { name: "Light" })).toBeChecked();
  expect(
    screen.getByRole("button", { name: "Nord", pressed: false }),
  ).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  expect(
    await screen.findByRole("button", { name: "Nord", pressed: true }),
  ).toBeVisible();
  expect(screen.getByRole("radio", { name: "Dark" })).toBeChecked();
  expect(host.pickTheme).toHaveBeenLastCalledWith({
    theme: "nord",
  });
});

it("previews a theme in the sample alone, with the group of the theme shown first", async () => {
  renderAppearance();
  const nord = await screen.findByRole("button", { name: "Nord" });
  expect(
    screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent),
  ).toEqual(["Light theme", "Dark theme"]);
  expect(sampleTheme("data-light-theme")).toBe("light");

  await userEvent.hover(nord);

  expect(sampleTheme("data-dark-theme")).toBe("nord");
  expect(document.documentElement).not.toHaveAttribute("data-dark-theme");
  await userEvent.unhover(nord);
  expect(sampleTheme("data-light-theme")).toBe("light");
});
