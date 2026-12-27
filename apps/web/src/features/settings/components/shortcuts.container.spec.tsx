import type { Preferences, SetPreferenceInput } from "@repo/sdk";
import type { KeyPress, ShortcutChanges } from "@repo/sdk/electron-bridge";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";

import type * as FakeHostModule from "~/__tests__/fake-host";
import { preferencesShowing } from "~/__tests__/server-state";
import { TooltipProvider } from "~/components/ui/tooltip";
import { ShortcutsContainer } from "~/features/settings/shortcuts.container";

const host = vi.hoisted(() => ({
  shortcuts: {} as ShortcutChanges,
  refuses: false,
  recordings: [] as boolean[],
  listeners: new Set<(press: KeyPress | null) => void>(),
}));

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await vi.importActual<typeof FakeHostModule>(
    "~/__tests__/fake-host",
  );
  return fakeHost(
    {
      preference: {
        get: async (): Promise<Preferences> => ({
          ...preferencesShowing(null),
          shortcuts: host.shortcuts,
        }),
        set: async (input: SetPreferenceInput) => {
          if (host.refuses) throw new Error("refused");
          if (input.name === "shortcuts") host.shortcuts = input.value;
          return null;
        },
      },
    },
    {
      recordShortcut: (recording) => {
        host.recordings.push(recording);
      },
      onShortcutPress: (listener) => {
        host.listeners.add(listener);
        return () => {
          host.listeners.delete(listener);
        };
      },
    },
  );
});

beforeEach(() => {
  host.shortcuts = {};
  host.refuses = false;
  host.recordings = [];
  host.listeners.clear();
});

async function openShortcuts() {
  const user = userEvent.setup();
  const view = render(
    <QueryClientProvider client={new QueryClient()}>
      <TooltipProvider>
        <ShortcutsContainer />
      </TooltipProvider>
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: "Shortcuts" });
  return { user, view };
}

function chordButton(label: string): HTMLElement {
  return screen.getByRole("button", {
    name: (name) => name.startsWith(`Change the shortcut of ${label} `),
  });
}

async function shows(label: string, keys: string): Promise<void> {
  await waitFor(() => {
    expect(chordButton(label)).toHaveTextContent(keys);
  });
}

function row(label: string): HTMLElement {
  const found = screen
    .getAllByRole("listitem")
    .find((item) => item.textContent.startsWith(label));
  if (found === undefined) throw new Error(`no row for ${label}`);
  return found;
}

function press(
  pressed: Pick<KeyPress, "key" | "code"> & Partial<KeyPress>,
): void {
  act(() => {
    for (const listener of host.listeners) {
      listener({
        meta: false,
        alt: false,
        shift: false,
        ctrl: false,
        ...pressed,
      });
    }
  });
}

function pressCommand(letter: string): void {
  press({
    key: letter,
    code: `Key${letter.toUpperCase()}`,
    meta: true,
  });
}

it("groups the shortcuts, says which are fixed and keeps the note on Mission Control", async () => {
  await openShortcuts();

  expect(
    screen
      .getAllByRole("heading", { level: 2 })
      .map((title) => title.textContent),
  ).toEqual(["General", "Window", "Tasks", "Tabs", "Open file", "Flows"]);
  expect(chordButton("Command menu")).toHaveTextContent("⌘K");
  expect(chordButton("Command menu")).toHaveAccessibleName(
    "Change the shortcut of Command menu ⌘K",
  );
  expect(row("Close, or go back")).toHaveTextContent(/Fixed\s*Esc$/);
  expect(row("Go to tab 1 to 8")).toHaveTextContent(/Mission Control/);
  expect(chordButton("Forward")).toHaveTextContent(/⌘\]\s*or\s*⌃⇧-$/);
  expect(row("Forward")).toHaveTextContent(/The terminal keeps ⌃⇧-/);
  expect(
    within(row("Go to task 1 to 9")).queryByRole("button"),
  ).not.toBeInTheDocument();
});

it("records a new chord, shows it at once and keeps it", async () => {
  const { user } = await openShortcuts();

  await user.click(chordButton("Command menu"));
  await shows("Command menu", "Press keys…");
  expect(host.recordings).toEqual([true]);
  pressCommand("j");

  await shows("Command menu", "⌘J");
  expect(chordButton("Command menu")).toHaveFocus();
  expect(host.recordings).toEqual([true, false]);
  await waitFor(() => {
    expect(host.shortcuts).toMatchObject({
      darwin: { "command-menu": [{ key: "j", code: "KeyJ", meta: true }] },
    });
  });
});

it("cancels on Esc, clears on Delete, and ends when the shell ends the recording", async () => {
  const { user } = await openShortcuts();

  await user.click(chordButton("Back"));
  press({ key: "Escape", code: "Escape" });
  await shows("Back", "⌘[");

  await user.click(chordButton("Back"));
  act(() => {
    for (const listener of host.listeners) listener(null);
  });
  await shows("Back", "⌘[");

  await user.click(chordButton("Back"));
  press({ key: "Backspace", code: "Backspace" });
  await shows("Back", "Not set");
  await waitFor(() => {
    expect(host.shortcuts).toEqual({ darwin: { back: [] } });
  });
});

it("ends the recording when the focus leaves, when another row records and when the page goes", async () => {
  const { user, view } = await openShortcuts();

  await user.click(chordButton("Back"));
  await user.click(chordButton("Forward"));
  await shows("Back", "⌘[");
  await shows("Forward", "Press keys…");
  expect(host.recordings).toEqual([true, false, true]);

  await user.click(screen.getByRole("searchbox"));
  expect(host.recordings.at(-1)).toBe(false);

  await user.click(chordButton("Back"));
  view.unmount();
  expect(host.recordings.at(-1)).toBe(false);
  expect(host.listeners.size).toBe(0);
});

it("says which command has the chord, and gives it over on Replace or on Enter", async () => {
  const { user } = await openShortcuts();

  await user.click(chordButton("Back"));
  pressCommand("k");
  expect(screen.getByText("Used by “Command menu”")).toBeInTheDocument();
  await shows("Back", "⌘K");
  await user.click(screen.getByRole("button", { name: "Replace" }));

  await shows("Back", "⌘K");
  expect(chordButton("Back")).toHaveFocus();
  await shows("Command menu", "Not set");

  await user.click(chordButton("Forward"));
  pressCommand("k");
  press({ key: "Enter", code: "Enter" });
  await shows("Forward", "⌘K");
  await shows("Back", "Not set");
});

it("refuses a chord another command keeps for good, one the system keeps and one with no ⌘, and goes on recording", async () => {
  const { user } = await openShortcuts();
  await user.click(chordButton("Back"));

  press({ key: "1", code: "Digit1", meta: true });
  expect(screen.getByText("Reserved for “Go to task 1 to 9”")).toBeVisible();
  pressCommand("q");
  expect(screen.getByText("macOS keeps this one")).toBeVisible();
  press({ key: "a", code: "KeyA" });
  expect(screen.getByText("Add ⌘")).toBeVisible();
  await shows("Back", "Press keys…");

  pressCommand("j");
  await shows("Back", "⌘J");
  expect(screen.queryByText("Add ⌘")).not.toBeInTheDocument();
});

it("resets one shortcut, and asks first when its default chord now belongs to another", async () => {
  const { user } = await openShortcuts();
  await user.click(chordButton("Back"));
  pressCommand("k");
  press({ key: "Enter", code: "Enter" });

  await user.click(
    await screen.findByRole("button", { name: "Reset Command menu" }),
  );
  const replace = await screen.findByRole("button", { name: "Replace" });
  expect(screen.getByText("Used by “Back”")).toBeVisible();
  expect(replace).toHaveFocus();
  await user.keyboard("{Escape}");
  await shows("Command menu", "Not set");
  expect(chordButton("Command menu")).toHaveFocus();

  await user.click(
    await screen.findByRole("button", { name: "Reset Command menu" }),
  );
  await user.keyboard("{Enter}");
  await shows("Command menu", "⌘K");
  await shows("Back", "Not set");

  await user.click(await screen.findByRole("button", { name: "Reset Back" }));
  await shows("Back", "⌘[");
  expect(chordButton("Back")).toHaveFocus();
  expect(
    screen.queryByRole("button", { name: /^Reset (?!all)/ }),
  ).not.toBeInTheDocument();
});

it("names every command a reset would take a chord from", async () => {
  const { user } = await openShortcuts();
  for (const [label, letter] of [
    ["Back", "t"],
    ["Forward", "p"],
  ] as const) {
    await user.click(chordButton(label));
    pressCommand(letter);
    press({ key: "Enter", code: "Enter" });
    await shows(label, `⌘${letter.toUpperCase()}`);
  }

  await user.click(
    await screen.findByRole("button", { name: "Reset Open a file in a tab" }),
  );

  expect(await screen.findByText("Used by “Back” and “Forward”")).toBeVisible();
});

it("resets all, and only when something changed", async () => {
  host.shortcuts = { darwin: { back: [], find: [] }, linux: { back: [] } };
  const { user } = await openShortcuts();
  const all = screen.getByRole("button", { name: "Reset all" });

  await user.click(all);

  await shows("Back", "⌘[");
  expect(all).toHaveAttribute("aria-disabled", "true");
  await waitFor(() => {
    expect(host.shortcuts).toEqual({ linux: { back: [] } });
  });
});

it("filters by name or by key, and says when nothing matches", async () => {
  const { user } = await openShortcuts();
  const filter = screen.getByRole("searchbox", { name: "Filter shortcuts" });

  await user.type(filter, "cmd k");
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  expect(row("Command menu")).toBeVisible();

  await user.clear(filter);
  await user.type(filter, "rockets");
  expect(screen.getByRole("status")).toHaveTextContent("No shortcut matches.");
});

it("puts the chord back when the change cannot be saved", async () => {
  const { user } = await openShortcuts();
  host.refuses = true;

  await user.click(chordButton("Back"));
  pressCommand("j");

  await shows("Back", "⌘[");
  expect(host.shortcuts).toEqual({});
});
