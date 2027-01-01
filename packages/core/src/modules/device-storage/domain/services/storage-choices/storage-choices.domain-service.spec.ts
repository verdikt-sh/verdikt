import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  DEFAULT_SCOPE,
  PERSONAL_SCOPE,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import {
  CustomRuleGoneException,
  CustomRuleTakenException,
  RulePatternRefusedException,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.exceptions";
import { StorageChoicesDomainService } from "@repo/core/modules/device-storage/domain/services/storage-choices/storage-choices.domain-service";
import type { StorageChoicesChange } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import { describe, expect, it } from "vitest";

const ORG = "0193f5a0-7c1e-7a00-8000-000000000001";
const RULE = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const OTHER_RULE = "0193f5a0-7c1e-7a00-8000-0000000000a2";

const domain = new StorageChoicesDomainService();
const INITIAL = domain.initial();

function after(...changes: StorageChoicesChange[]) {
  return changes.reduce(
    (choices, change) => domain.changed(choices, change),
    INITIAL,
  );
}

const NODE_MODULES = {
  id: RULE,
  pattern: "node_modules",
  scope: "all",
  action: { type: "remove", unusedDays: 7 },
} as const;

describe("StorageChoicesDomainService", () => {
  it("keeps everything for as long as today when nothing was chosen", () => {
    expect(domain.keepIn(INITIAL, ORG)).toEqual({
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
    });
  });

  it("follows an organisation's choice, then the default one, value by value", () => {
    const choices = after(
      {
        type: "choose",
        scope: DEFAULT_SCOPE,
        keep: { conversations: 30, documentDays: 30 },
        send: {},
      },
      {
        type: "choose",
        scope: ORG,
        keep: { conversations: null },
        send: {},
      },
    );

    expect(domain.keepIn(choices, ORG)).toMatchObject({
      conversations: null,
      documentDays: 30,
    });
    expect(domain.keepIn(choices, PERSONAL_SCOPE)).toMatchObject({
      conversations: 30,
    });
  });

  it("goes back to the default one, and writes nothing of an organisation left without a choice", () => {
    const choices = after(
      {
        type: "choose",
        scope: ORG,
        keep: { conversations: 7 },
        send: { side: true },
      },
      {
        type: "inherit",
        scope: ORG,
        keep: ["conversations"],
        send: ["side"],
      },
    );

    expect(choices).toEqual(INITIAL);
  });

  it("resets one scope alone", () => {
    const choices = after(
      { type: "choose", scope: ORG, keep: { ahead: "all" }, send: {} },
      {
        type: "choose",
        scope: PERSONAL_SCOPE,
        keep: { onArchive: 7 },
        send: {},
      },
      { type: "reset", scope: ORG },
    );

    expect(choices.organisations).toEqual({});
    expect(choices.personal.keep).toEqual({ onArchive: 7 });
  });

  it("keeps the load and the backups the same way for every scope", () => {
    expect(() =>
      after({ type: "choose", scope: ORG, keep: { backups: 1 }, send: {} }),
    ).toThrow(ArgumentInvalidException);
  });

  it("has no choice to send a personal task", () => {
    expect(() =>
      after({
        type: "choose",
        scope: PERSONAL_SCOPE,
        keep: {},
        send: { side: true },
      }),
    ).toThrow(ArgumentInvalidException);
  });

  it("pins an item once, and unpins it", () => {
    const item = { kind: "worktrees", id: "w1" } as const;
    const pinned = after(
      { type: "pin", items: [item] },
      { type: "pin", items: [item] },
    );

    expect(pinned.pinned).toEqual([item]);
    expect(domain.isPinned(pinned, item)).toBe(true);
    expect(domain.isPinned(pinned, { ...item, kind: "run-code" })).toBe(false);
    expect(
      domain.changed(pinned, { type: "unpin", items: [item] }).pinned,
    ).toEqual([]);
  });

  it("holds one exception for a member or a repository, the last one", () => {
    const subject = { type: "member", id: "m1", name: "Ada" } as const;
    const choices = after(
      { type: "except", exception: { subject, act: "never-ahead" } },
      { type: "except", exception: { subject, act: "always-keep" } },
    );

    expect(choices.exceptions).toEqual([{ subject, act: "always-keep" }]);
    expect(
      domain.changed(choices, { type: "unexcept", subject }).exceptions,
    ).toEqual([]);
  });

  it("adds, edits in place and removes a custom rule", () => {
    const added = after(
      {
        type: "save-rule",
        rule: { ...NODE_MODULES, pattern: " node_modules " },
      },
      {
        type: "save-rule",
        rule: { ...NODE_MODULES, id: OTHER_RULE, pattern: "*.log" },
      },
    );
    const edited = domain.changed(added, {
      type: "save-rule",
      rule: { ...NODE_MODULES, action: { type: "remove", unusedDays: 30 } },
    });

    expect(added.customRules[0]).toEqual(NODE_MODULES);
    expect(edited.customRules.map(({ id }) => id)).toEqual([RULE, OTHER_RULE]);
    expect(edited.customRules[0]?.action).toEqual({
      type: "remove",
      unusedDays: 30,
    });
    expect(
      domain.changed(edited, { type: "remove-rule", id: RULE }).customRules,
    ).toHaveLength(1);
    expect(() =>
      domain.changed(INITIAL, { type: "remove-rule", id: RULE }),
    ).toThrow(CustomRuleGoneException);
  });

  it("refuses a rule its scope already has, and a pattern that names everything", () => {
    const added = after({ type: "save-rule", rule: NODE_MODULES });

    expect(() =>
      domain.changed(added, {
        type: "save-rule",
        rule: { ...NODE_MODULES, id: OTHER_RULE },
      }),
    ).toThrow(CustomRuleTakenException);
    expect(
      domain.changed(added, {
        type: "save-rule",
        rule: { ...NODE_MODULES, id: OTHER_RULE, scope: ORG },
      }).customRules,
    ).toHaveLength(2);
    expect(() =>
      after({ type: "save-rule", rule: { ...NODE_MODULES, pattern: "**" } }),
    ).toThrow(RulePatternRefusedException);
  });
});
