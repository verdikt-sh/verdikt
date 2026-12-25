import type { Preferences } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { preferencesShowing } from "~/__tests__/server-state";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { ReportsContainer } from "~/features/settings/reports.container";

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<Preferences>>(),
  set: vi.fn<(choice: unknown) => Promise<null>>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({ preference: { get: host.get, set: host.set } });
});

beforeEach(() => {
  host.get.mockReset().mockResolvedValue(preferencesShowing(null));
  host.set.mockReset().mockResolvedValue(null);
  Element.prototype.scrollIntoView = vi.fn();
});

async function shown() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReportsContainer />
      <ToasterMount />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: "Reports" });
}

async function saved(): Promise<unknown> {
  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledOnce();
  });
  return host.set.mock.lastCall?.[0];
}

it("starts with Claude writing, gh posting and the actions attached", async () => {
  await shown();

  expect(screen.getByRole("radio", { name: "Claude" })).toBeChecked();
  expect(
    screen.getByRole("switch", { name: "Post with the GitHub CLI" }),
  ).toBeChecked();
  expect(
    screen.getByRole("switch", { name: "Attach your last actions" }),
  ).toBeChecked();
});

it("shows what was chosen before", async () => {
  host.get.mockResolvedValue({
    ...preferencesShowing(null),
    reportWriter: "as-is",
    reportPostsWithGh: false,
    reportAttachesActions: false,
  });
  await shown();

  expect(screen.getByRole("radio", { name: "Me" })).toBeChecked();
  expect(
    screen.getByRole("switch", { name: "Post with the GitHub CLI" }),
  ).not.toBeChecked();
  expect(
    screen.getByRole("switch", { name: "Attach your last actions" }),
  ).not.toBeChecked();
});

it("saves who writes the issue", async () => {
  await shown();
  fireEvent.click(screen.getByRole("radio", { name: "Me" }));

  expect(await saved()).toEqual({ name: "reportWriter", value: "as-is" });
});

it.each([
  ["Post with the GitHub CLI", "reportPostsWithGh"],
  ["Attach your last actions", "reportAttachesActions"],
])("saves %s once switched", async (title, name) => {
  await shown();
  fireEvent.click(screen.getByRole("switch", { name: title }));

  expect(await saved()).toEqual({ name, value: false });
});

it("puts a refused switch back and says the change was not saved", async () => {
  host.set.mockRejectedValueOnce(new Error("refused"));
  await shown();
  fireEvent.click(
    screen.getByRole("switch", { name: "Attach your last actions" }),
  );

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("switch", { name: "Attach your last actions" }),
  ).toBeChecked();
});

it("never attaches the prompts, and offers no switch for it", async () => {
  await shown();

  expect(
    screen.getByText("Their names only. Your prompts are never attached."),
  ).toBeInTheDocument();
  expect(screen.getAllByRole("switch")).toHaveLength(2);
});
