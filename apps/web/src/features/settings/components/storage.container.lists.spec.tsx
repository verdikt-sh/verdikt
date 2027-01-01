import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import {
  type FakeStorage,
  fakeStorage,
  scopeSettings,
  storageChoices,
  storageOverview,
} from "~/__tests__/device-storage";
import { NORTHWIND_ID } from "~/__tests__/server-state";
import { renderStorage, stubStorageScreen } from "~/__tests__/storage-screens";

const host = vi.hoisted(() => {
  const nothing: { deviceStorage: object } = { deviceStorage: {} };
  return nothing;
});

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const { CONNECTED_TO_NORTHWIND, preferencesShowing } =
    await import("~/__tests__/server-state");
  const members = Array.from({ length: 70 }, (_, at) => ({
    id: `member-${String(at)}`,
    name: `Teammate ${String(at)}`,
    you: false,
  }));
  const client = {
    get deviceStorage() {
      return host.deviceStorage;
    },
    server: { get: () => Promise.resolve(CONNECTED_TO_NORTHWIND) },
    preference: { get: () => Promise.resolve(preferencesShowing(null)) },
    team: { board: () => Promise.resolve({ members, cards: [], next: 1 }) },
    repo: {
      list: () => Promise.resolve({ repos: [{ id: "r", name: "platform" }] }),
    },
  };
  return fakeHost(client as never);
});

const NORTHWIND = [scopeSettings(NORTHWIND_ID)];

let restore: () => void = () => undefined;

beforeEach(() => {
  restore = stubStorageScreen();
});

afterEach(() => {
  restore();
});

function open(choices = storageChoices(NORTHWIND)): FakeStorage {
  const held = { choices, overview: storageOverview(), items: [] };
  host.deviceStorage = fakeStorage(held, {});
  renderStorage();
  return held;
}

it("finds a teammate or a repository by its name in a new exception", async () => {
  const held = open();
  fireEvent.click(
    await screen.findByRole("button", { name: "Add an exception" }),
  );
  const dialog = await screen.findByRole("dialog", {
    name: "Add an exception",
  });
  fireEvent.click(
    await within(dialog).findByRole("button", {
      name: "For platform (repository)",
    }),
  );

  expect(await screen.findAllByRole("option")).toHaveLength(50);
  expect(screen.getByText("21 more. Type to find one.")).toBeInTheDocument();

  fireEvent.change(screen.getByPlaceholderText(/^Find a teammate/u), {
    target: { value: "mate 69" },
  });
  fireEvent.click(await screen.findByRole("option", { name: "Teammate 69" }));
  fireEvent.click(within(dialog).getByRole("button", { name: /^Add/u }));

  await waitFor(() => {
    expect(held.choices.exceptions).toEqual([
      {
        subject: { type: "member", id: "member-69", name: "Teammate 69" },
        act: "always-keep",
      },
    ]);
  });
});

it("shows the first exceptions and rules, and all of them when asked", async () => {
  open(
    storageChoices(NORTHWIND, {
      exceptions: Array.from({ length: 25 }, (_, at) => ({
        subject: {
          type: "member" as const,
          id: String(at),
          name: `Teammate ${String(at)}`,
        },
        act: "always-keep" as const,
      })),
      customRules: Array.from({ length: 22 }, (_, at) => ({
        id: String(at),
        pattern: `folder-${String(at)}`,
        scope: "all" as const,
        action: { type: "never-send" as const },
      })),
    }),
  );
  await screen.findByText("folder-0");

  const exceptions = { name: /^Remove the exception for/u };
  const rules = { name: /^Remove the rule for/u };
  expect(screen.getAllByRole("button", exceptions)).toHaveLength(20);
  expect(screen.getAllByRole("button", rules)).toHaveLength(20);

  fireEvent.click(
    screen.getByRole("button", { name: "Show all 25 exceptions" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Show all 22 rules" }));

  expect(screen.getAllByRole("button", exceptions)).toHaveLength(25);
  expect(screen.getAllByRole("button", rules)).toHaveLength(22);
  expect(screen.getAllByRole("button", { name: "Show fewer" })).toHaveLength(2);
});
