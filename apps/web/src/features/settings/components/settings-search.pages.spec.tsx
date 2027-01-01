import { QueryClient } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import { CLAUDE, CODEX } from "~/__tests__/agents";
import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { notificationPlaces } from "~/__tests__/notifiers";
import { renderAt } from "~/__tests__/render-at";
import {
  CONNECTED_TO_NORTHWIND,
  NORTHWIND_ID,
  preferencesShowing,
} from "~/__tests__/server-state";
import { AgentsContainer } from "~/features/settings/agents.container";
import { AppearanceContainer } from "~/features/settings/appearance.container";
import { GeneralContainer } from "~/features/settings/general.container";
import { FoundSettingContext } from "~/features/settings/hooks/use-found-setting";
import { searchableSettings } from "~/features/settings/lib/settings-search";
import { NotificationsContainer } from "~/features/settings/notifications.container";
import { ScriptsContainer } from "~/features/settings/scripts.container";
import { ShortcutsContainer } from "~/features/settings/shortcuts.container";
import { StorageContainer } from "~/features/settings/storage.container";
import type { SettingsSection } from "~/lib/settings-section";

const ABSENT = { ...CODEX, id: "absent", label: "Absent" };

vi.mock("~/lib/host", async () => {
  const { fakeHost } = await import("~/__tests__/fake-host");
  const { overviewOf } = await import("~/__tests__/agent-accounts");
  const { fakeStorage, scopeSettings, storageChoices, storageOverview } =
    await import("~/__tests__/device-storage");
  return fakeHost({
    agentAccount: {
      overview: () => Promise.resolve({ overview: overviewOf(), next: 1 }),
    },
    agentProvider: {
      list: () => Promise.resolve({ agents: [CLAUDE, CODEX, ABSENT] }),
      find: ({ agent }) =>
        Promise.resolve({
          installation:
            agent === ABSENT.id
              ? null
              : { path: "/usr/local/bin/agent", version: "1.0.0" },
        }),
      models: () =>
        Promise.resolve({
          complete: true,
          hooksOff: false,
          models: [
            {
              value: "default",
              displayName: "Default",
              description: null,
              effortLevels: ["low", "high"],
              supportsFastMode: false,
              isDefault: true,
              disabled: false,
              version: null,
              older: false,
              resolvedModel: null,
            },
          ],
        }),
    },
    deviceStorage: fakeStorage({
      choices: storageChoices([scopeSettings(NORTHWIND_ID)]),
      overview: storageOverview({}, [
        {
          agent: CLAUDE.id,
          path: null,
          bytes: 1_000_000,
          measuredAt: null,
          isUnread: false,
        },
      ]),
      items: [],
    }),
    notification: {
      places: () => Promise.resolve(notificationPlaces()),
    },
    preference: { get: () => Promise.resolve(preferencesShowing(null)) },
    server: { get: () => Promise.resolve(CONNECTED_TO_NORTHWIND) },
    script: {
      trusted: () =>
        Promise.resolve({
          repos: [],
          personalFlows: [],
          personalTools: [],
          personalMcpServers: [],
          portRangeSize: 10,
        }),
    },
    session: {
      agentInstruction: () => Promise.resolve({ text: "Text", lines: 1 }),
      additions: () =>
        Promise.resolve({
          additions: [
            { kind: "flow-step", parts: [] },
            { kind: "flow-change", parts: [] },
            { kind: "flow-new", parts: [] },
            { kind: "tool-change", parts: [] },
            { kind: "tool-new", parts: [] },
          ],
        }),
    },
  });
});

const PAGES: Partial<Record<SettingsSection, ComponentType>> = {
  general: GeneralContainer,
  appearance: AppearanceContainer,
  notifications: NotificationsContainer,
  shortcuts: ShortcutsContainer,
  agents: AgentsContainer,
  scripts: ScriptsContainer,
  storage: StorageContainer,
};

const EVERYTHING = searchableSettings({
  platform: "darwin",
  organization: "Northwind",
  inOrganisation: true,
  severalAccounts: true,
  absent: [],
});

const ROWS = EVERYTHING.filter(({ id }) => !id.startsWith("page-"));

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.animate = vi.fn<Element["animate"]>();
  return () => {
    vi.unstubAllGlobals();
  };
});

it("gives each setting an id of its own", () => {
  expect(new Set(EVERYTHING.map(({ id }) => id)).size).toBe(EVERYTHING.length);
});

it.each(ROWS)(
  "shows $title on the page $section when it is found",
  async (setting) => {
    const Shown = PAGES[setting.section];
    if (Shown === undefined) {
      throw new Error(`add the page ${setting.section} to PAGES`);
    }
    const onShown = vi.fn();
    renderAt({
      path: `/settings/${setting.section}`,
      queryClient: new QueryClient(),
      screen: (
        <FoundSettingContext value={{ setting, onShown }}>
          <Shown />
        </FoundSettingContext>
      ),
    });

    await vi.waitFor(() => {
      expect(onShown).toHaveBeenCalled();
    });
  },
);
