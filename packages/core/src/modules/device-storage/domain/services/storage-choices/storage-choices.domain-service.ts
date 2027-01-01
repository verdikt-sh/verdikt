import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import {
  DEFAULT_SCOPE,
  PERSONAL_SCOPE,
  type StorageScope,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import {
  CustomRuleGoneException,
  CustomRuleTakenException,
  RulePatternRefusedException,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.exceptions";
import type { ItemRef } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import type {
  CustomRule,
  DeviceStorageChoices,
  KeepRuleName,
  KeepRules,
  NewCustomRule,
  ScopeChoices,
  StorageChoicesChange,
  StorageException,
} from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import {
  DEVICE_STORAGE_CHOICES_DEFAULTS,
  KEEP_RULES_DEFAULTS,
} from "@repo/core/modules/preference/domain/preference/device-storage-choices.catalog";
import { patternRefusalOf } from "@repo/sdk/rule-pattern";

const DEVICE_WIDE = [
  "load",
  "backups",
] as const satisfies readonly KeepRuleName[];

const NOTHING_CHOSEN: ScopeChoices = { keep: {}, send: {} };

interface ScopeWrite {
  scope: StorageScope;
  chosen: ScopeChoices;
}

function isSameItem(one: ItemRef, other: { kind: string; id: string }) {
  return one.kind === other.kind && one.id === other.id;
}

function isSameSubject(
  one: Omit<StorageException["subject"], "name">,
  other: Omit<StorageException["subject"], "name">,
): boolean {
  return one.type === other.type && one.id === other.id;
}

function without<Values extends object>(
  values: Values,
  names: readonly (keyof Values)[],
): Values {
  const left = { ...values };
  for (const name of names) {
    delete left[name];
  }
  return left;
}

export interface MovableRef extends ItemRef {
  kind: "archived-documents" | "conversations";
}

export interface MoveRule {
  days: number | null;
  decidedIn: StorageScope;
  isPinned: boolean;
}

export type EventsRule = { type: "latest" } | { type: "age"; days: number };

@Injectable()
export class StorageChoicesDomainService {
  public chosenIn(
    choices: DeviceStorageChoices,
    scope: StorageScope,
  ): ScopeChoices {
    if (scope === DEFAULT_SCOPE) {
      return choices.defaults;
    }
    return scope === PERSONAL_SCOPE
      ? choices.personal
      : (choices.organisations[scope] ?? NOTHING_CHOSEN);
  }

  public keepIn(choices: DeviceStorageChoices, scope: StorageScope): KeepRules {
    return {
      ...KEEP_RULES_DEFAULTS,
      ...choices.defaults.keep,
      ...(scope === DEFAULT_SCOPE
        ? {}
        : without(this.chosenIn(choices, scope).keep, DEVICE_WIDE)),
    };
  }

  public isRuleChanged(
    rule: KeepRuleName,
    { before, after }: Record<"before" | "after", DeviceStorageChoices>,
  ): boolean {
    const scopes = new Set([
      DEFAULT_SCOPE,
      PERSONAL_SCOPE,
      ...Object.keys(before.organisations),
      ...Object.keys(after.organisations),
    ]);
    return [...scopes].some(
      (scope) =>
        this.keepIn(before, scope)[rule] !== this.keepIn(after, scope)[rule],
    );
  }

  public isRuled(rule: KeepRuleName, choices: DeviceStorageChoices): boolean {
    return this.scopesOf(choices).some(
      (scope) => this.keepIn(choices, scope)[rule] !== null,
    );
  }

  public isBackToLatest({
    before,
    after,
  }: Record<"before" | "after", DeviceStorageChoices>): boolean {
    return (
      this.eventsRuleIn(before).type !== "latest" &&
      this.eventsRuleIn(after).type === "latest"
    );
  }

  public eventsRuleIn(choices: DeviceStorageChoices): EventsRule {
    const days = this.scopesOf(choices).flatMap(
      (scope) => this.keepIn(choices, scope)["session-events"] ?? [],
    );
    return days.length === 0
      ? { type: "latest" }
      : { type: "age", days: Math.min(...days) };
  }

  private scopesOf(choices: DeviceStorageChoices): StorageScope[] {
    return [
      DEFAULT_SCOPE,
      PERSONAL_SCOPE,
      ...Object.keys(choices.organisations),
    ];
  }

  public isPinned(choices: DeviceStorageChoices, item: ItemRef): boolean {
    return choices.pinned.some((pinned) => isSameItem(item, pinned));
  }

  public moveRuleOf(
    choices: DeviceStorageChoices,
    { scope, item }: { scope: StorageScope; item: MovableRef },
  ): MoveRule {
    const own = this.chosenIn(choices, scope).keep[item.kind];
    return {
      days: this.keepIn(choices, scope)[item.kind],
      decidedIn: own === undefined ? DEFAULT_SCOPE : scope,
      isPinned: this.isPinned(choices, item),
    };
  }

  public changed(
    choices: DeviceStorageChoices,
    change: StorageChoicesChange,
  ): DeviceStorageChoices {
    switch (change.type) {
      case "choose":
        return this.chosen(choices, change);
      case "inherit": {
        const { keep, send } = this.chosenIn(choices, change.scope);
        return this.written(choices, {
          scope: change.scope,
          chosen: {
            keep: without(keep, change.keep),
            send: without(send, change.send),
          },
        });
      }
      case "reset":
        return this.written(choices, {
          scope: change.scope,
          chosen: NOTHING_CHOSEN,
        });
      case "device":
        return { ...choices, ...change.settings };
      case "except":
        return {
          ...choices,
          exceptions: [
            ...choices.exceptions.filter(
              ({ subject }) =>
                !isSameSubject(subject, change.exception.subject),
            ),
            change.exception,
          ],
        };
      case "unexcept":
        return {
          ...choices,
          exceptions: choices.exceptions.filter(
            ({ subject }) => !isSameSubject(subject, change.subject),
          ),
        };
      case "pin":
        return {
          ...choices,
          pinned: [
            ...choices.pinned,
            ...change.items
              .filter((item) => !this.isPinned(choices, item))
              .map(({ kind, id }) => ({ kind, id })),
          ],
        };
      case "unpin":
        return {
          ...choices,
          pinned: choices.pinned.filter(
            (pinned) => !change.items.some((item) => isSameItem(item, pinned)),
          ),
        };
      case "save-rule":
        return this.withRule(choices, change.rule);
      case "remove-rule":
        this.assertKnown(choices, change.id);
        return {
          ...choices,
          customRules: choices.customRules.filter(({ id }) => id !== change.id),
        };
      default:
        return change satisfies never;
    }
  }

  private chosen(
    choices: DeviceStorageChoices,
    { scope, keep, send }: Extract<StorageChoicesChange, { type: "choose" }>,
  ): DeviceStorageChoices {
    if (scope !== DEFAULT_SCOPE && DEVICE_WIDE.some((name) => name in keep)) {
      throw new ArgumentInvalidException(
        "The load and the backups are kept the same way for every scope",
      );
    }
    if (scope === PERSONAL_SCOPE && Object.keys(send).length > 0) {
      throw new ArgumentInvalidException("A personal task is never sent");
    }
    const before = this.chosenIn(choices, scope);
    return this.written(choices, {
      scope,
      chosen: {
        keep: { ...before.keep, ...keep },
        send: { ...before.send, ...send },
      },
    });
  }

  private written(
    choices: DeviceStorageChoices,
    { scope, chosen }: ScopeWrite,
  ): DeviceStorageChoices {
    if (scope === DEFAULT_SCOPE) {
      return { ...choices, defaults: chosen };
    }
    if (scope === PERSONAL_SCOPE) {
      return { ...choices, personal: chosen };
    }
    const isEmpty =
      Object.keys(chosen.keep).length === 0 &&
      Object.keys(chosen.send).length === 0;
    const others = without(choices.organisations, [scope]);
    return {
      ...choices,
      organisations: isEmpty ? others : { ...others, [scope]: chosen },
    };
  }

  private withRule(
    choices: DeviceStorageChoices,
    { id, action, scope, ...rule }: NewCustomRule,
  ): DeviceStorageChoices {
    const pattern = rule.pattern.trim();
    const refusal = patternRefusalOf(pattern);
    if (refusal !== null) {
      throw new RulePatternRefusedException("The pattern cannot be used", {
        metadata: { refusal },
      });
    }
    const others = choices.customRules.filter((one) => one.id !== id);
    const isTaken = others.some(
      (one) =>
        one.pattern === pattern &&
        one.scope === scope &&
        one.action.type === action.type,
    );
    if (isTaken) {
      throw new CustomRuleTakenException("The scope already has this rule");
    }
    if (id === null) {
      throw new ArgumentInvalidException("A rule is kept under an id");
    }
    const saved: CustomRule = { id, pattern, scope, action };
    const at = choices.customRules.findIndex((one) => one.id === id);
    return {
      ...choices,
      customRules:
        at === -1 ? [...others, saved] : choices.customRules.with(at, saved),
    };
  }

  public assertKnown(choices: DeviceStorageChoices, id: string): void {
    if (!choices.customRules.some((rule) => rule.id === id)) {
      throw new CustomRuleGoneException("The rule is no longer there");
    }
  }

  public initial(): DeviceStorageChoices {
    return DEVICE_STORAGE_CHOICES_DEFAULTS;
  }
}
