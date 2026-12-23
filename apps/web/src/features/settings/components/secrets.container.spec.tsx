import type { SecretOverview } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { SecretsContainer } from "~/features/settings/secrets.container";
import { THIS_DEVICE } from "~/lib/secret-place";

const host = vi.hoisted(() => ({
  list: vi.fn<() => Promise<unknown>>(),
  set: vi.fn<(input: unknown) => Promise<unknown>>(),
  delete: vi.fn<(input: unknown) => Promise<unknown>>(),
  keepInFile: vi.fn<() => Promise<unknown>>(),
  notify: vi.fn<(code: string) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    flowSecret: {
      list: () => host.list(),
      set: (input: unknown) => host.set(input),
      delete: (input: unknown) => host.delete(input),
      keepInFile: () => host.keepInFile(),
    },
  };
  return {
    hostPlatform: "darwin",
    orpc: createTanstackQueryUtils(client as never),
  };
});

const DAY = 24 * 60 * 60 * 1000;

function daysAgo(days: number): string {
  return new Date(Date.now() - days * DAY).toISOString();
}

const KEPT: SecretOverview = {
  place: "keychain",
  fileOffered: false,
  file: "/home/ada/.config/verdikt/secrets.env",
  unreadable: false,
  kept: [
    {
      name: "SLACK_BOT_TOKEN",
      preview: "xoxb••••",
      flows: null,
      setAt: daysAgo(10),
      replacedAt: daysAgo(3),
      usedAt: daysAgo(0),
      usedBy: ["ship", "ship-compare"],
    },
    {
      name: "NPM_TOKEN",
      preview: "••••",
      flows: ["ship-compare"],
      setAt: daysAgo(2),
      replacedAt: null,
      usedAt: null,
      usedBy: [],
    },
  ],
  shell: [{ name: "GITHUB_TOKEN", usedBy: ["ship"] }],
  flows: ["ship", "ship-compare"],
  shortest: 8,
};

const NO_KEYRING: SecretOverview = {
  ...KEPT,
  place: null,
  fileOffered: true,
  kept: [],
};

beforeEach(() => {
  for (const call of Object.values(host)) call.mockReset();
  host.list.mockResolvedValue(KEPT);
});

function openSecrets(): void {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <SecretsContainer />
    </QueryClientProvider>,
  );
}

function rowOf(name: string): HTMLElement {
  const row = screen
    .getAllByRole("listitem")
    .find((item) => within(item).queryByText(name) !== null);
  if (!row) throw new Error(`no row for ${name}`);
  return row;
}

it("lists the secrets this Mac keeps by name, with where they are used, and the ones read from the shell", async () => {
  openSecrets();

  await screen.findByText("SLACK_BOT_TOKEN");
  expect(
    screen.getByRole("heading", { level: 2, name: "This Mac" }),
  ).toBeInTheDocument();
  expect(screen.getByText("encrypted by the Keychain")).toBeInTheDocument();
  expect(rowOf("SLACK_BOT_TOKEN")).toHaveTextContent(
    /xoxb•••• · replaced 3d ago/u,
  );
  expect(rowOf("SLACK_BOT_TOKEN")).toHaveTextContent(
    "used by /ship, /ship-compare · last used now",
  );
  expect(rowOf("NPM_TOKEN")).toHaveTextContent(
    "•••• · added 2d ago · only for /ship-compare",
  );
  expect(rowOf("NPM_TOKEN")).toHaveTextContent("used by no flow · never used");
  const shell = screen.getByRole("list", { name: "Secrets from your shell" });
  expect(shell).toHaveTextContent("GITHUB_TOKENshellused by /ship");
  expect(
    screen.getByText("read, not kept · agents see these too"),
  ).toBeInTheDocument();
});

it("adds a secret for every flow, and closes once it is kept", async () => {
  host.set.mockResolvedValue({ state: "set", refusal: null });
  openSecrets();
  await screen.findByText("SLACK_BOT_TOKEN");

  fireEvent.click(screen.getByRole("button", { name: "Add a secret" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent(
    "Kept on this Mac, encrypted by the Keychain. Shorter than 8 characters is refused: it could not be masked.",
  );
  fireEvent.change(within(dialog).getByLabelText("Name"), {
    target: { value: "SENTRY_TOKEN" },
  });
  const value = within(dialog).getByLabelText("Value");
  expect(value).toHaveAttribute("type", "password");
  fireEvent.change(value, { target: { value: "sntrys-planted-0001" } });
  fireEvent.click(within(dialog).getByRole("button", { name: /Save/u }));

  await vi.waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  expect(host.set).toHaveBeenCalledWith({
    name: "SENTRY_TOKEN",
    value: "sntrys-planted-0001",
    flows: null,
  });
});

it("says why a value is refused, and keeps the dialog open", async () => {
  host.set.mockResolvedValue({ state: "refused", refusal: "short" });
  openSecrets();
  await screen.findByText("SLACK_BOT_TOKEN");

  fireEvent.click(screen.getByRole("button", { name: "Add a secret" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Name"), {
    target: { value: "SHORT" },
  });
  fireEvent.change(within(dialog).getByLabelText("Value"), {
    target: { value: "abc" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: /Save/u }));

  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "Shorter than 8 characters is refused: it could not be masked.",
  );
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});

it("replaces a secret under its name, and keeps it to the flows it was limited to", async () => {
  host.set.mockResolvedValue({ state: "set", refusal: null });
  openSecrets();
  await screen.findByText("NPM_TOKEN");

  fireEvent.click(screen.getByRole("button", { name: "Replace NPM_TOKEN" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Replace NPM_TOKEN");
  expect(within(dialog).getByLabelText("Name")).toHaveAttribute("readonly");
  fireEvent.change(within(dialog).getByLabelText("Value"), {
    target: { value: "npm_planted_rotated_02" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: /Save/u }));

  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledWith({
      name: "NPM_TOKEN",
      value: "npm_planted_rotated_02",
      flows: ["ship-compare"],
    });
  });
});

it("deletes a secret once asked, and says the flows that name it will ask for it", async () => {
  host.delete.mockResolvedValue({ deleted: true });
  openSecrets();
  await screen.findByText("SLACK_BOT_TOKEN");

  fireEvent.click(
    screen.getByRole("button", { name: "Delete SLACK_BOT_TOKEN" }),
  );
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Delete SLACK_BOT_TOKEN?");
  expect(dialog).toHaveTextContent(
    "Flows that name it ask for it before launch.",
  );
  expect(host.delete).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", { name: /^Delete/u }));

  await vi.waitFor(() => {
    expect(host.delete).toHaveBeenCalledWith({ name: "SLACK_BOT_TOKEN" });
  });
});

it("keeps nothing on a computer without a keyring until the user agrees to the plain-text file", async () => {
  host.list.mockResolvedValue(NO_KEYRING);
  host.keepInFile.mockResolvedValue({ kept: true });
  openSecrets();

  expect(
    await screen.findByText(`No keyring on ${THIS_DEVICE.device}`),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      /Secrets go to \/home\/ada\/.config\/verdikt\/secrets.env, in plain text, readable by you only \(0600\)/u,
    ),
  ).toBeInTheDocument();
  expect(
    screen.getByText(
      /A secret input typed when a flow starts is kept the same way in flow-run-inputs.json, next to it, as long as its run exists\./u,
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Add a secret" }),
  ).not.toBeInTheDocument();

  host.list.mockResolvedValue({ ...NO_KEYRING, place: "file" });
  fireEvent.click(
    screen.getByRole("button", { name: "Keep them in the file" }),
  );

  expect(
    await screen.findByText("secrets.env · 0600 · plain text"),
  ).toBeInTheDocument();
  expect(host.keepInFile).toHaveBeenCalledTimes(1);
  expect(
    screen.getByRole("button", { name: "Add a secret" }),
  ).toBeInTheDocument();
});

it("says when the secrets it keeps cannot be read, what to do, and reads them again on demand", async () => {
  host.list.mockResolvedValue({ ...KEPT, unreadable: true, kept: [] });
  openSecrets();

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent(
    "Verdikt could not read the secrets it keeps",
  );
  expect(alert).toHaveTextContent("Unlock your keychain");

  host.list.mockResolvedValue(KEPT);
  fireEvent.click(within(alert).getByRole("button", { name: "Read again" }));

  expect(await screen.findByText("SLACK_BOT_TOKEN")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("only reads again, and lets nothing be entered, while the keychain may still give the secrets back", async () => {
  host.list.mockResolvedValue({
    ...KEPT,
    place: null,
    unreadable: true,
    kept: [],
  });
  openSecrets();

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent(
    "Verdikt never writes over secrets it could not read.",
  );
  expect(
    within(alert)
      .getAllByRole("button")
      .map((button) => button.textContent),
  ).toEqual(["Read again"]);
  expect(
    screen.queryByRole("button", { name: "Add a secret" }),
  ).not.toBeInTheDocument();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

it("offers the plain-text file when the keyring that encrypted the secrets is gone", async () => {
  host.list.mockResolvedValue({ ...NO_KEYRING, unreadable: true });
  host.keepInFile.mockResolvedValue({ kept: true });
  openSecrets();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Verdikt could not read the secrets it keeps",
  );
  expect(screen.getByRole("status")).toHaveTextContent(
    `What ${THIS_DEVICE.keyring} encrypted stays where it is.`,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Keep them in the file" }),
  );

  await vi.waitFor(() => {
    expect(host.keepInFile).toHaveBeenCalledTimes(1);
  });
});

it("lets a secret be entered again, from the alert, when the ones it keeps stay unreadable", async () => {
  host.list.mockResolvedValue({ ...KEPT, unreadable: true, kept: [] });
  openSecrets();

  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent(
    /enter again the ones your flows need.+Conversations begun before then stay on this device/u,
  );
  fireEvent.click(within(alert).getByRole("button", { name: "Enter again" }));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
});
