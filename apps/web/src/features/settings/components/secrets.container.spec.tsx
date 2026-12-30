import type { SecretOverview } from "@repo/sdk";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { CommonSecretsContainer } from "~/features/settings/common-secrets.container";
import { OrganizationSecretsContainer } from "~/features/settings/organization-secrets.container";
import { PersonalSecretsContainer } from "~/features/settings/personal-secrets.container";
import { THIS_DEVICE } from "~/lib/secret-place";
import type { SecretsPageSpace } from "~/lib/settings-section";

const host = vi.hoisted(() => ({
  list: vi.fn<(input: unknown) => Promise<unknown>>(),
  server: vi.fn<() => Promise<unknown>>(),
  set: vi.fn<(input: unknown) => Promise<unknown>>(),
  delete: vi.fn<(input: unknown) => Promise<unknown>>(),
  keepInFile: vi.fn<() => Promise<unknown>>(),
  notify: vi.fn<(code: string, values?: unknown) => void>(),
}));

vi.mock("~/lib/notify", async () => {
  const { failureNoticeOn } = await import("~/__tests__/fake-failure-notice");
  return { notify: host.notify, notifyFailure: failureNoticeOn(host.notify) };
});

vi.mock("~/lib/host", async () => {
  const { createTanstackQueryUtils } = await import("@orpc/tanstack-query");
  const client = {
    tool: { get: () => Promise.resolve(null) },
    server: { get: () => host.server() },
    flowSecret: {
      list: (input: unknown) => host.list(input),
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
      tools: [],
      setAt: daysAgo(10),
      replacedAt: daysAgo(3),
      usedAt: daysAgo(0),
      usedBy: ["ship", "ship-compare"],
      usedByTools: ["reports/publish"],
    },
    {
      name: "NPM_TOKEN",
      preview: "••••",
      flows: ["ship-compare"],
      tools: [],
      setAt: daysAgo(2),
      replacedAt: null,
      usedAt: null,
      usedBy: [],
      usedByTools: [],
    },
  ],
  shell: [{ name: "GITHUB_TOKEN", usedBy: ["ship"] }],
  flows: ["ship", "ship-compare"],
  tools: [],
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
  host.server.mockResolvedValue({ connections: [], shown: null });
});

const PERSONAL: SecretsPageSpace = { space: null };

const COMMON_SECRETS_NOTE =
  "Every organization, and Personal, reads these. A secret of its own with the same name wins.";

function secretsPageOf(space: SecretsPageSpace): ReactNode {
  if ("common" in space) return <CommonSecretsContainer />;
  if (space.space === null) return <PersonalSecretsContainer />;
  return <OrganizationSecretsContainer orgId={space.space} />;
}

function openSecrets(space: SecretsPageSpace = PERSONAL) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const screenWith = (page: boolean) => (
    <QueryClientProvider client={queryClient}>
      {page && secretsPageOf(space)}
    </QueryClientProvider>
  );
  const { rerender } = render(screenWith(true));
  return {
    queryClient,
    leave: () => {
      rerender(screenWith(false));
    },
  };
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
    screen.getByRole("heading", { level: 2, name: "On this Mac" }),
  ).toBeInTheDocument();
  expect(screen.getByText("encrypted by the Keychain")).toBeInTheDocument();
  expect(rowOf("SLACK_BOT_TOKEN")).toHaveTextContent(
    "xoxb••••Used by /ship, /ship-compare, reports/publish, last used now · replaced 3d ago",
  );
  expect(rowOf("NPM_TOKEN")).toHaveTextContent(
    "••••Used by no flow and no tool, never used · added 2d ago · only for /ship-compare",
  );
  const shell = screen.getByRole("list", { name: "Secrets from your shell" });
  expect(shell).toHaveTextContent("GITHUB_TOKENUsed by /ship");
  expect(
    screen.getByText("read, not kept. Agents see these"),
  ).toBeInTheDocument();
});

it("says what to add when this Mac keeps no secret, and leaves the shell out when it has none", async () => {
  host.list.mockResolvedValue({ ...KEPT, kept: [], shell: [] });
  openSecrets();

  expect(
    await screen.findByText(
      "Add a token or a key that a script needs, such as SLACK_BOT_TOKEN.",
    ),
  ).toBeInTheDocument();
  expect(
    screen
      .getAllByRole("heading", { level: 2 })
      .map((heading) => heading.textContent),
  ).toEqual(["On this Mac"]);
  expect(
    screen.getByRole("button", { name: "Add a secret" }),
  ).toBeInTheDocument();
});

it("says the secrets could not be loaded, and loads them on Try again", async () => {
  host.list.mockRejectedValueOnce(new Error("unread"));
  openSecrets();

  expect(
    await screen.findByText("Your secrets could not be loaded."),
  ).toBeInTheDocument();
  const tryAgain = screen.getByRole("button", { name: "Try again" });
  tryAgain.focus();
  fireEvent.click(tryAgain);

  expect(await screen.findByText("SLACK_BOT_TOKEN")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Add a secret" })).toHaveFocus();
  expect(
    screen.queryByText("Your secrets could not be loaded."),
  ).not.toBeInTheDocument();
});

it("moves the focus to the page's title after Try again when no secret can be added and the shell has none", async () => {
  host.list
    .mockRejectedValueOnce(new Error("unread"))
    .mockResolvedValue({ ...NO_KEYRING, shell: [] });
  openSecrets();
  const tryAgain = await screen.findByRole("button", { name: "Try again" });
  tryAgain.focus();
  fireEvent.click(tryAgain);

  await vi.waitFor(() => {
    expect(tryAgain).not.toBeInTheDocument();
  });
  expect(
    screen.queryByRole("button", { name: "Add a secret" }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("heading", { level: 1, name: "Secrets" }),
  ).toHaveFocus();
});

it("adds a secret for every flow, and closes once it is kept", async () => {
  host.set.mockResolvedValue({ state: "set", refusal: null });
  const { queryClient } = openSecrets();
  await screen.findByText("SLACK_BOT_TOKEN");

  fireEvent.click(screen.getByRole("button", { name: "Add a secret" }));
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent(
    "Kept on this Mac, encrypted by the Keychain. Use at least 8 characters: Verdikt could not hide a shorter value in logs.",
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
    from: { space: null },
    name: "SENTRY_TOKEN",
    value: "sntrys-planted-0001",
    flows: null,
    tools: [],
  });
  await vi.waitFor(() => {
    expect(queryClient.getMutationCache().getAll()).toEqual([]);
  });
});

it("keeps Try again in place, with the focus and off, while the secrets are read again", async () => {
  const again = Promise.withResolvers<unknown>();
  host.list
    .mockRejectedValueOnce(new Error("unread"))
    .mockReturnValueOnce(again.promise);
  openSecrets();
  const tryAgain = await screen.findByRole("button", { name: "Try again" });
  tryAgain.focus();
  fireEvent.click(tryAgain);

  await vi.waitFor(() => {
    expect(tryAgain).toHaveAttribute("aria-disabled", "true");
  });
  expect(tryAgain).toBeInTheDocument();
  expect(tryAgain).toBeEnabled();
  expect(tryAgain).toHaveFocus();
  expect(
    screen.getByText("Your secrets could not be loaded."),
  ).toBeInTheDocument();
  fireEvent.click(tryAgain);
  expect(host.list).toHaveBeenCalledTimes(2);

  again.reject(new Error("unread"));

  await vi.waitFor(() => {
    expect(tryAgain).toHaveAttribute("aria-disabled", "false");
  });
  expect(tryAgain).toHaveFocus();
});

it("says a later read failed, above the secrets it already had, until one succeeds", async () => {
  const { queryClient } = openSecrets();
  await screen.findByText("SLACK_BOT_TOKEN");
  const again = Promise.withResolvers<unknown>();
  host.list
    .mockRejectedValueOnce(new Error("unread"))
    .mockReturnValueOnce(again.promise);

  await queryClient.invalidateQueries();

  const tryAgain = await screen.findByRole("button", { name: "Try again" });
  expect(
    screen.getByText("Your secrets could not be loaded."),
  ).toBeInTheDocument();
  expect(screen.getByText("SLACK_BOT_TOKEN")).toBeInTheDocument();
  tryAgain.focus();
  fireEvent.click(tryAgain);
  await vi.waitFor(() => {
    expect(tryAgain).toHaveAttribute("aria-disabled", "true");
  });
  expect(tryAgain).toBeEnabled();
  expect(tryAgain).toHaveFocus();

  again.resolve(KEPT);

  await vi.waitFor(() => {
    expect(tryAgain).not.toBeInTheDocument();
  });
  expect(screen.getByRole("button", { name: "Add a secret" })).toHaveFocus();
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
    "Use at least 8 characters: Verdikt could not hide a shorter value in logs.",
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
      from: { space: null },
      name: "NPM_TOKEN",
      value: "npm_planted_rotated_02",
      flows: ["ship-compare"],
      tools: [],
    });
  });
});

it("deletes a secret once asked, and says the flows and tools that name it will ask for it", async () => {
  host.delete.mockResolvedValue({ deleted: true });
  openSecrets();
  await screen.findByText("SLACK_BOT_TOKEN");

  fireEvent.click(
    screen.getByRole("button", { name: "Delete SLACK_BOT_TOKEN" }),
  );
  const dialog = await screen.findByRole("dialog");
  expect(dialog).toHaveTextContent("Delete SLACK_BOT_TOKEN?");
  expect(dialog).toHaveTextContent(
    "Flows and tools that name it ask for it before they run.",
  );
  expect(host.delete).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole("button", { name: /^Delete/u }));

  await vi.waitFor(() => {
    expect(host.delete).toHaveBeenCalledWith({
      from: { space: null },
      name: "SLACK_BOT_TOKEN",
    });
  });
});

it("lists, adds and deletes the secrets of the organisation its page names, not those of the organisation shown", async () => {
  const acme = "0197a6f0-0000-7000-8000-00000000ac01";
  const globex = "0197a6f0-0000-7000-8000-00000000ac02";
  host.server.mockResolvedValue({ connections: [], shown: globex });
  host.set.mockResolvedValue({ state: "set", refusal: null });
  host.delete.mockResolvedValue({ deleted: true });
  openSecrets({ space: acme });
  await screen.findByText("SLACK_BOT_TOKEN");
  expect(host.list).toHaveBeenCalledWith({ from: { space: acme } });
  expect(host.list).not.toHaveBeenCalledWith({ from: { space: globex } });

  fireEvent.click(screen.getByRole("button", { name: "Replace NPM_TOKEN" }));
  const dialog = await screen.findByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Value"), {
    target: { value: "npm_planted_rotated_02" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: /Save/u }));
  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledWith(
      expect.objectContaining({ from: { space: acme }, name: "NPM_TOKEN" }),
    );
  });
  await vi.waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  await confirmDeletion("SLACK_BOT_TOKEN");
  await vi.waitFor(() => {
    expect(host.delete).toHaveBeenCalledWith({
      from: { space: acme },
      name: "SLACK_BOT_TOKEN",
    });
  });
});

it("keeps the secrets of every organisation in the common space, and says a secret of an organisation wins", async () => {
  host.set.mockResolvedValue({ state: "set", refusal: null });
  openSecrets({ common: true });
  await screen.findByText("SLACK_BOT_TOKEN");
  expect(host.list).toHaveBeenCalledWith({ from: { common: true } });
  expect(
    screen.getByText(COMMON_SECRETS_NOTE, { exact: false }),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Add a secret" }));
  const dialog = await screen.findByRole("dialog");
  expect(within(dialog).getByText(COMMON_SECRETS_NOTE)).toBeInTheDocument();
  fireEvent.change(within(dialog).getByLabelText("Name"), {
    target: { value: "SENTRY_TOKEN" },
  });
  fireEvent.change(within(dialog).getByLabelText("Value"), {
    target: { value: "sentry_planted_01" },
  });
  fireEvent.click(within(dialog).getByRole("button", { name: /Save/u }));
  await vi.waitFor(() => {
    expect(host.set).toHaveBeenCalledWith(
      expect.objectContaining({
        from: { common: true },
        name: "SENTRY_TOKEN",
      }),
    );
  });
});

it("does not say a secret of an organisation wins outside the common space", async () => {
  openSecrets();
  await screen.findByText("SLACK_BOT_TOKEN");
  expect(
    screen.queryByText(COMMON_SECRETS_NOTE, { exact: false }),
  ).not.toBeInTheDocument();
});

async function confirmDeletion(name: string): Promise<void> {
  fireEvent.click(
    await screen.findByRole("button", { name: `Delete ${name}` }),
  );
  const dialog = await screen.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: /^Delete/u }));
}

it("takes a deleted secret off the list before the answer, with the focus on Add a secret", async () => {
  host.delete.mockReturnValue(new Promise(() => undefined));
  openSecrets();
  await confirmDeletion("SLACK_BOT_TOKEN");

  await vi.waitFor(() => {
    expect(screen.queryByText("SLACK_BOT_TOKEN")).not.toBeInTheDocument();
  });
  expect(screen.getByText("NPM_TOKEN")).toBeInTheDocument();
  await vi.waitFor(() => {
    expect(screen.getByRole("button", { name: "Add a secret" })).toHaveFocus();
  });
});

it.each([
  ["refuses", () => Promise.reject(new Error("refused"))],
  ["could not erase it", () => Promise.resolve({ deleted: false })],
])(
  "puts a secret back at its place, and says so, when the host %s",
  async (_case, answer) => {
    host.delete.mockImplementation(answer);
    openSecrets();
    await confirmDeletion("SLACK_BOT_TOKEN");

    await vi.waitFor(() => {
      expect(host.notify).toHaveBeenCalledExactlyOnceWith(
        "SECRET.NOT_DELETED",
        {
          name: "SLACK_BOT_TOKEN",
          device: "this Mac",
        },
      );
    });
    expect(
      screen
        .getAllByRole("button", { name: /^Replace / })
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Replace SLACK_BOT_TOKEN", "Replace NPM_TOKEN"]);
  },
);

it("says a secret was not deleted even once the page is left", async () => {
  const answer = Promise.withResolvers<unknown>();
  host.delete.mockReturnValue(answer.promise);
  const { leave } = openSecrets();
  await confirmDeletion("SLACK_BOT_TOKEN");
  await vi.waitFor(() => {
    expect(host.delete).toHaveBeenCalledOnce();
  });

  leave();
  answer.reject(new Error("refused"));

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledExactlyOnceWith("SECRET.NOT_DELETED", {
      name: "SLACK_BOT_TOKEN",
      device: "this Mac",
    });
  });
});

it("says the first of two secrets was not deleted when only the second was", async () => {
  const first = Promise.withResolvers<unknown>();
  host.delete
    .mockReturnValueOnce(first.promise)
    .mockResolvedValue({ deleted: true });
  openSecrets();
  await confirmDeletion("SLACK_BOT_TOKEN");
  await vi.waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  await confirmDeletion("NPM_TOKEN");
  await vi.waitFor(() => {
    expect(host.delete).toHaveBeenCalledTimes(2);
  });

  first.reject(new Error("refused"));

  await vi.waitFor(() => {
    expect(host.notify).toHaveBeenCalledExactlyOnceWith("SECRET.NOT_DELETED", {
      name: "SLACK_BOT_TOKEN",
      device: "this Mac",
    });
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
    await screen.findByText("in secrets.env, plain text, readable by you only"),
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
    /enter again the ones your flows and tools need.+Conversations begun before then stay on this device/u,
  );
  fireEvent.click(within(alert).getByRole("button", { name: "Enter again" }));
  expect(await screen.findByRole("dialog")).toBeInTheDocument();
});
