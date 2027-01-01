import type {
  DeviceStorageChoices,
  KeepRules,
  ScopeSettings,
  SendRule,
} from "@repo/sdk";
import { describe, expect, it } from "vitest";

import {
  isUnsavedRule,
  sendsByDefault,
  withStorageChange,
} from "~/features/settings/lib/storage-change";

const NORTHWIND = "0193f5a0-7c1e-7a00-8000-000000000001";

const KEEP: KeepRules = {
  "run-code": null,
  "uncommitted-files": null,
  conversations: null,
  "archived-documents": null,
  "session-events": null,
  load: 90,
  backups: 3,
  ahead: "small",
  documentDays: 7,
  onArchive: 0,
};

const KINDS = ["documents", "conversations", "side", "load"] as const;

function settings(
  scope: string,
  rules: Partial<Record<(typeof KINDS)[number], SendRule>> = {},
): ScopeSettings {
  return {
    scope,
    chosenKeep: [],
    chosenSend: [],
    keep: KEEP,
    sends: KINDS.map((kind) => ({
      kind,
      sends: kind === "documents" || kind === "conversations",
      rule: rules[kind] ?? "choice",
      decidedBy: "default",
      isFull: false,
    })),
    serverKeeps: null,
    isServerKeepsUnread: false,
  };
}

const CHOICES: DeviceStorageChoices = {
  isReadable: true,
  maxBytes: null,
  atLimit: "make-room",
  removeAgentFiles: false,
  loadOnHover: true,
  exceptions: [],
  customRules: [],
  pinned: [],
  scopes: [settings("default"), settings("personal"), settings(NORTHWIND)],
};

function scopeIn({ scopes }: DeviceStorageChoices, scope: string) {
  const found = scopes.find((one) => one.scope === scope);
  if (found === undefined) {
    throw new Error(`no scope ${scope}`);
  }
  return found;
}

function sent({ sends }: ScopeSettings) {
  return sends.filter((answer) => answer.sends).map(({ kind }) => kind);
}

describe("withStorageChange", () => {
  it("gives a changed default to the scopes that chose nothing", () => {
    const own = withStorageChange(CHOICES, {
      type: "choose",
      scope: NORTHWIND,
      keep: { "run-code": 30 },
      send: {},
    });

    const changed = withStorageChange(own, {
      type: "choose",
      scope: "default",
      keep: { "run-code": 365, backups: 1 },
      send: {},
    });

    expect(scopeIn(changed, "personal").keep).toMatchObject({
      "run-code": 365,
      backups: 1,
    });
    expect(scopeIn(changed, NORTHWIND)).toMatchObject({
      chosenKeep: ["run-code"],
      keep: { "run-code": 30, backups: 1 },
    });
  });

  it("follows the default again once a choice is given up", () => {
    const own = withStorageChange(CHOICES, {
      type: "choose",
      scope: NORTHWIND,
      keep: { conversations: 7 },
      send: { documents: false },
    });
    expect(sent(scopeIn(own, NORTHWIND))).toEqual(["conversations"]);

    const inherited = withStorageChange(own, {
      type: "inherit",
      scope: NORTHWIND,
      keep: ["conversations"],
      send: ["documents"],
    });

    expect(inherited).toEqual(CHOICES);
    expect(withStorageChange(own, { type: "reset", scope: NORTHWIND })).toEqual(
      CHOICES,
    );
  });

  it("goes back to what is sent at first once a default is given up, whatever it answered before", () => {
    const kept = withStorageChange(CHOICES, {
      type: "choose",
      scope: "default",
      keep: {},
      send: { side: true, documents: false },
    });

    const reset = withStorageChange(kept, { type: "reset", scope: "default" });

    expect(sent(scopeIn(reset, NORTHWIND))).toEqual([
      "documents",
      "conversations",
    ]);
  });

  it("sends the rest of a conversation only with the conversation", () => {
    const withRest = withStorageChange(CHOICES, {
      type: "choose",
      scope: "default",
      keep: {},
      send: { side: true },
    });
    expect(sent(scopeIn(withRest, NORTHWIND))).toContain("side");

    const without = withStorageChange(withRest, {
      type: "choose",
      scope: "default",
      keep: {},
      send: { conversations: false },
    });

    expect(sent(scopeIn(without, NORTHWIND))).toEqual(["documents"]);
    expect(
      sent(
        scopeIn(
          withStorageChange(without, {
            type: "choose",
            scope: "default",
            keep: {},
            send: { conversations: true },
          }),
          NORTHWIND,
        ),
      ),
    ).toContain("side");
  });

  it("leaves what the organization decides as it is", () => {
    const ruled = {
      ...CHOICES,
      scopes: [
        settings("default"),
        settings(NORTHWIND, { documents: "required" }),
      ],
    };

    const changed = withStorageChange(ruled, {
      type: "choose",
      scope: "default",
      keep: {},
      send: { documents: false },
    });

    expect(sent(scopeIn(changed, NORTHWIND))).toContain("documents");
    expect(sendsByDefault(scopeIn(changed, "default"), "documents")).toBe(
      false,
    );
  });

  it("keeps one exception for each person or repository", () => {
    const subject = { type: "repository", id: "web", name: "web" } as const;
    const kept = withStorageChange(CHOICES, {
      type: "except",
      exception: { subject, act: "always-keep" },
    });

    const changed = withStorageChange(kept, {
      type: "except",
      exception: { subject, act: "never-ahead" },
    });

    expect(changed.exceptions).toEqual([{ subject, act: "never-ahead" }]);
    expect(
      withStorageChange(changed, { type: "unexcept", subject }).exceptions,
    ).toEqual([]);
  });

  it("shows a new rule before the host names it, and an edited one in place", () => {
    const rule = {
      pattern: "node_modules",
      scope: "all",
      action: { type: "remove", unusedDays: 7 },
    } as const;

    const [added] = withStorageChange(CHOICES, {
      type: "save-rule",
      rule: { ...rule, id: null },
    }).customRules;
    expect(added).toMatchObject(rule);
    expect(isUnsavedRule(added?.id ?? "")).toBe(true);

    const saved = { ...rule, id: "one" };
    const changed = withStorageChange(
      { ...CHOICES, customRules: [saved, { ...saved, id: "two" }] },
      { type: "save-rule", rule: { ...saved, pattern: "dist" } },
    );
    expect(changed.customRules.map(({ pattern }) => pattern)).toEqual([
      "dist",
      "node_modules",
    ]);
    expect(
      withStorageChange(changed, { type: "remove-rule", id: "one" })
        .customRules,
    ).toHaveLength(1);
  });

  it("pins an item once, and unpins it", () => {
    const items = [{ kind: "conversations", id: "a" } as const];
    const pinned = withStorageChange(
      withStorageChange(CHOICES, { type: "pin", items }),
      { type: "pin", items },
    );

    expect(pinned.pinned).toEqual(items);
    expect(withStorageChange(pinned, { type: "unpin", items }).pinned).toEqual(
      [],
    );
  });

  it("changes the settings of the device alone", () => {
    expect(
      withStorageChange(CHOICES, {
        type: "device",
        settings: { maxBytes: 5_000_000_000 },
      }),
    ).toEqual({ ...CHOICES, maxBytes: 5_000_000_000 });
  });
});
