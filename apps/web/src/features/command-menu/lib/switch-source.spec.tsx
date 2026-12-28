import { expect, it, vi } from "vitest";

import { menuGroups } from "~/features/command-menu/lib/commands";
import type {
  MenuContext,
  MenuEffects,
  MenuItem,
} from "~/features/command-menu/lib/sources";
import {
  type SpaceChoices,
  switchSource,
} from "~/features/command-menu/lib/switch-source";
import { search } from "~/lib/match";
import { NO_UNREAD_COMMENTS } from "~/lib/row-actions";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";
const CONTOSO = "0193f5a0-7c1e-7a00-8000-000000000002";

const ORGANISATIONS = [
  { orgId: NORTHWIND, name: "Northwind" },
  { orgId: CONTOSO, name: "Contoso" },
];

function contextIn(current: string | null): MenuContext {
  const spaces: SpaceChoices = {
    organisations: ORGANISATIONS,
    current,
    insightsOf: null,
  };
  return {
    tasks: [],
    archived: null,
    onScreen: null,
    recent: [],
    rowContext: {
      agentLaunchBlocks: { any: null, of: () => null },
      shownSessionId: null,
      statusOf: (listed) => listed.status,
      unreadCommentsOf: NO_UNREAD_COMMENTS,
      surface: "command-menu",
      openIn: null,
    },
    shownDocument: null,
    spaces,
    flow: null,
    keymap: null,
    flows: [],
    tools: null,
  };
}

function offered(current: string | null, query = "switch"): string[] {
  const source = switchSource(contextIn(current));
  return search(source, query).hits.map((hit) => source.present(hit).name.text);
}

it("offers every other space, Personal first, never the one shown", () => {
  expect(offered(NORTHWIND)).toEqual([
    "Switch to Personal",
    "Switch to Contoso",
  ]);
  expect(offered(null)).toEqual(["Switch to Northwind", "Switch to Contoso"]);
});

it("offers nothing to switch to without an organisation", () => {
  const source = switchSource({
    ...contextIn(null),
    spaces: { organisations: [], current: null, insightsOf: null },
  });

  expect(search(source, "switch").hits).toEqual([]);
});

it("finds a space by its name, and switches to it", async () => {
  const switchTo = vi.fn<MenuEffects["switchTo"]>(() =>
    Promise.resolve("navigated"),
  );
  const items: MenuItem[] = menuGroups("contoso", contextIn(NORTHWIND)).flatMap(
    ({ items: shown }) => shown,
  );
  const item = items.find(({ name }) => name.text === "Switch to Contoso");

  await item?.run({
    go: () => Promise.resolve("navigated"),
    runRowAction: () => ({ kind: "refused" }),
    fireShortcut: () => Promise.resolve("stayed"),
    switchTo,
    opener: null,
  });

  expect(switchTo).toHaveBeenCalledWith(CONTOSO);
});

it("stays out of the menu at rest", () => {
  expect(
    menuGroups("", contextIn(NORTHWIND))
      .flatMap(({ items }) => items)
      .some(({ name }) => name.text.startsWith("Switch to")),
  ).toBe(false);
});
