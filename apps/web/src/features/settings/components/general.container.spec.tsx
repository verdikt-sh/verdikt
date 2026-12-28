import { ORPCError } from "@orpc/client";
import type { CommandInstall, Preferences } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { preferencesShowing } from "~/__tests__/server-state";
import { ToasterMount } from "~/components/app-shell/toaster-mount";
import { GeneralContainer } from "~/features/settings/general.container";

const host = vi.hoisted(() => ({
  get: vi.fn<() => Promise<Preferences>>(),
  set: vi.fn<(choice: unknown) => Promise<null>>(),
  writer: vi.fn<() => Promise<{ agent: string | null }>>(),
  install: vi.fn<() => Promise<CommandInstall>>(),
}));

const NOT_INSTALLED: CommandInstall = {
  name: "verdikt",
  state: "absent",
  file: "/home/ada/.local/bin/verdikt",
  onPath: true,
  pathLine: null,
};

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  return fakeHost({
    system: {
      info: () =>
        Promise.resolve({
          version: "0.4.2",
          channel: "beta" as const,
          platform: "darwin",
          pid: 1,
          startedAt: "2026-11-11T09:00:00.000Z",
          bootMs: null,
        }),
    },
    preference: { get: host.get, set: host.set },
    problemReport: { writer: host.writer },
    commandInstall: {
      get: () => Promise.resolve(NOT_INSTALLED),
      install: host.install,
      remove: () => Promise.resolve(NOT_INSTALLED),
    },
  });
});

beforeEach(() => {
  host.get.mockReset().mockResolvedValue(preferencesShowing(null));
  host.writer.mockReset().mockResolvedValue({ agent: "claude" });
  host.set.mockReset().mockResolvedValue(null);
  Element.prototype.scrollIntoView = vi.fn();
});

async function shown() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <GeneralContainer />
      <ToasterMount />
    </QueryClientProvider>,
  );
  await screen.findByRole("region", { name: "Problem reports" });
  await screen.findByRole("switch", { name: "Attach your last actions" });
}

async function saved(): Promise<unknown> {
  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledOnce();
  });
  return host.set.mock.lastCall?.[0];
}

it("starts with the agent that can write writing, gh posting and the actions attached", async () => {
  await shown();

  expect(await screen.findByRole("radio", { name: "Claude" })).toBeChecked();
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
    shortcuts: {},
  });
  await shown();

  expect(await screen.findByRole("radio", { name: "Me" })).toBeChecked();
  expect(
    screen.getByRole("switch", { name: "Post with the GitHub CLI" }),
  ).not.toBeChecked();
  expect(
    screen.getByRole("switch", { name: "Attach your last actions" }),
  ).not.toBeChecked();
});

it("saves who writes the issue", async () => {
  await shown();
  fireEvent.click(await screen.findByRole("radio", { name: "Me" }));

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

it("names the version of the app, its release channel and its licence", async () => {
  await shown();

  expect(
    await screen.findByText("Verdikt 0.4.2 · beta channel · MIT licence"),
  ).toBeInTheDocument();
});

it("installs the command, then offers to remove it", async () => {
  host.install.mockResolvedValue({ ...NOT_INSTALLED, state: "installed" });
  await shown();
  fireEvent.click(await screen.findByRole("button", { name: "Install" }));

  expect(
    await screen.findByRole("button", { name: "Remove" }),
  ).toBeInTheDocument();
});

it("says why the command was not installed, and offers it again", async () => {
  host.install.mockRejectedValueOnce(
    new ORPCError("COMMAND_INSTALL.NOT_WRITTEN"),
  );
  await shown();
  fireEvent.click(await screen.findByRole("button", { name: "Install" }));

  expect(
    await screen.findByText("Verdikt cannot write in this folder."),
  ).toBeInTheDocument();
  expect(await screen.findByRole("button", { name: "Install" })).toBeEnabled();
});

it("offers no choice of who writes the issue when no installed agent can", async () => {
  host.writer.mockResolvedValue({ agent: null });
  await shown();
  await waitFor(() => {
    expect(host.writer).toHaveBeenCalled();
  });

  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  expect(screen.queryByText("Who writes the issue")).not.toBeInTheDocument();
  expect(screen.getAllByRole("switch")).toHaveLength(2);
});
