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

  expect(
    screen.getByRole("combobox", { name: "Who writes the issue" }),
  ).toHaveTextContent("Claude");
  expect(
    screen.getByRole("switch", { name: "Post with gh when signed in" }),
  ).toBeChecked();
  expect(
    screen.getByRole("switch", { name: "Attach recent actions" }),
  ).toBeChecked();
});

it("shows what was chosen before", async () => {
  host.get.mockResolvedValue({
    ...preferencesShowing(null),
    reportWriter: "as-is",
    reportPostsWithGh: false,
    reportAttachesActions: false,
    shortcuts: {},
  });
  await shown();

  expect(
    screen.getByRole("combobox", { name: "Who writes the issue" }),
  ).toHaveTextContent("Me, as is");
  expect(
    screen.getByRole("switch", { name: "Post with gh when signed in" }),
  ).not.toBeChecked();
  expect(
    screen.getByRole("switch", { name: "Attach recent actions" }),
  ).not.toBeChecked();
});

it("saves who writes the issue", async () => {
  await shown();
  fireEvent.keyDown(
    screen.getByRole("combobox", { name: "Who writes the issue" }),
    { key: "Enter" },
  );
  fireEvent.keyDown(await screen.findByRole("option", { name: "Me, as is" }), {
    key: "Enter",
  });

  expect(await saved()).toEqual({ name: "reportWriter", value: "as-is" });
});

it.each([
  ["Post with gh when signed in", "reportPostsWithGh"],
  ["Attach recent actions", "reportAttachesActions"],
])("saves %s once switched", async (title, name) => {
  await shown();
  fireEvent.click(screen.getByRole("switch", { name: title }));

  expect(await saved()).toEqual({ name, value: false });
});

it("puts a refused switch back and says the change was not saved", async () => {
  host.set.mockRejectedValueOnce(new Error("refused"));
  await shown();
  fireEvent.click(
    screen.getByRole("switch", { name: "Attach recent actions" }),
  );

  expect(
    await screen.findByText("Couldn't save your change"),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("switch", { name: "Attach recent actions" }),
  ).toBeChecked();
});

it("never attaches the prompts, and offers no switch for it", async () => {
  await shown();

  expect(screen.getByText("Always off")).toBeInTheDocument();
  expect(screen.getAllByRole("switch")).toHaveLength(2);
});
