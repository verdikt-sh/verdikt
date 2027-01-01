import type {
  DeviceStorageChoices,
  KeepRuleName,
  KeepRules,
  ScopeSettings,
  SendKind,
  StorageChoicesChange,
  StorageException,
  StoredItemRef,
} from "@repo/sdk";
import {
  resolveSend,
  SEND_CHOICE_DEFAULTS,
  type SendRules,
} from "@repo/sdk/send-rule";

import { KEEP_OPTIONS } from "~/features/settings/lib/keep-options";
import { keysOf } from "~/lib/keys-of";
import { choicesIn } from "~/lib/sent-kinds";
import { DEFAULT_SCOPE } from "~/lib/storage-search";

type Change<Type extends StorageChoicesChange["type"]> = Extract<
  StorageChoicesChange,
  { type: Type }
>;

type Subject = Omit<StorageException["subject"], "name">;

type SendAnswer = ScopeSettings["sends"][number];

const UNSAVED = "unsaved:";

const NAMES = keysOf(KEEP_OPTIONS);

function isSameSubject(one: Subject, other: Subject): boolean {
  return one.type === other.type && one.id === other.id;
}

function isSameItem(one: { kind: string; id: string }, other: StoredItemRef) {
  return one.kind === other.kind && one.id === other.id;
}

export function defaultScopeOf(
  choices: DeviceStorageChoices,
): ScopeSettings | null {
  return choices.scopes.find(({ scope }) => scope === DEFAULT_SCOPE) ?? null;
}

export function sendsByDefault(
  defaults: ScopeSettings,
  kind: SendKind,
): boolean {
  return choicesIn(defaults)[kind] ?? SEND_CHOICE_DEFAULTS[kind];
}

function keepOf(settings: ScopeSettings, defaults: ScopeSettings): KeepRules {
  const from = (name: KeepRuleName): KeepRules =>
    settings.chosenKeep.includes(name) ? settings.keep : defaults.keep;
  return {
    "run-code": from("run-code")["run-code"],
    "uncommitted-files": from("uncommitted-files")["uncommitted-files"],
    conversations: from("conversations").conversations,
    "archived-documents": from("archived-documents")["archived-documents"],
    "session-events": from("session-events")["session-events"],
    load: defaults.keep.load,
    backups: defaults.keep.backups,
    ahead: from("ahead").ahead,
    documentDays: from("documentDays").documentDays,
    onArchive: from("onArchive").onArchive,
  };
}

function sendsOf(
  settings: ScopeSettings,
  defaults: ScopeSettings,
): SendAnswer[] {
  const rules: SendRules = Object.fromEntries(
    settings.sends.map(({ kind, rule }) => [kind, rule]),
  );
  return settings.sends.map((answer) =>
    answer.decidedBy === "personal" || answer.decidedBy === "unreadable"
      ? answer
      : {
          ...answer,
          ...resolveSend({
            kind: answer.kind,
            isPersonal: false,
            rules,
            own: choicesIn(settings),
            defaults: choicesIn(defaults),
          }),
        },
  );
}

function unionOf<Name>(names: readonly Name[], added: readonly Name[]): Name[] {
  return [...new Set([...names, ...added])];
}

function changedScope(
  settings: ScopeSettings,
  change: Change<"choose" | "inherit" | "reset">,
): ScopeSettings {
  switch (change.type) {
    case "choose": {
      const { keep, send } = change;
      const kept = settings.sends.map(({ kind }) => kind);
      const sent = kept.flatMap((kind) => {
        const sends = send[kind];
        return sends === undefined ? [] : [{ kind, sends }];
      });
      const names = NAMES.filter((name) => keep[name] !== undefined);
      return {
        ...settings,
        keep: { ...settings.keep, ...keep },
        chosenKeep: unionOf(settings.chosenKeep, names),
        chosenSend: [
          ...settings.chosenSend.filter(({ kind }) => send[kind] === undefined),
          ...sent,
        ],
      };
    }
    case "inherit":
      return {
        ...settings,
        chosenKeep: settings.chosenKeep.filter(
          (name) => !change.keep.includes(name),
        ),
        chosenSend: settings.chosenSend.filter(
          ({ kind }) => !change.send.includes(kind),
        ),
      };
    case "reset":
      return { ...settings, chosenKeep: [], chosenSend: [] };
    default:
      return change satisfies never;
  }
}

function withScope(
  choices: DeviceStorageChoices,
  change: Change<"choose" | "inherit" | "reset">,
): DeviceStorageChoices {
  const scopes = choices.scopes.map((settings) =>
    settings.scope === change.scope ? changedScope(settings, change) : settings,
  );
  const defaults = defaultScopeOf({ ...choices, scopes });
  return {
    ...choices,
    scopes: scopes.map((settings) =>
      defaults === null || settings.scope === DEFAULT_SCOPE
        ? settings
        : {
            ...settings,
            keep: keepOf(settings, defaults),
            sends: sendsOf(settings, defaults),
          },
    ),
  };
}

function unsavedRuleId({
  scope,
  action,
  pattern,
}: Omit<Change<"save-rule">["rule"], "id">): string {
  return `${UNSAVED}${scope}:${action.type}:${pattern}`;
}

export function isUnsavedRule(id: string): boolean {
  return id.startsWith(UNSAVED);
}

function withRule(
  choices: DeviceStorageChoices,
  { rule }: Change<"save-rule">,
): DeviceStorageChoices {
  const { id } = rule;
  const { customRules } = choices;
  return {
    ...choices,
    customRules:
      id === null
        ? [...customRules, { ...rule, id: unsavedRuleId(rule) }]
        : customRules.map((known) =>
            known.id === id ? { ...rule, id } : known,
          ),
  };
}

function withPins(
  choices: DeviceStorageChoices,
  { type, items }: Change<"pin" | "unpin">,
): DeviceStorageChoices {
  const others = choices.pinned.filter(
    (pinned) => !items.some((item) => isSameItem(pinned, item)),
  );
  return {
    ...choices,
    pinned:
      type === "unpin"
        ? others
        : [...others, ...items.map(({ kind, id }) => ({ kind, id }))],
  };
}

export function withStorageChange(
  choices: DeviceStorageChoices,
  change: StorageChoicesChange,
): DeviceStorageChoices {
  switch (change.type) {
    case "choose":
    case "inherit":
    case "reset":
      return withScope(choices, change);
    case "device":
      return { ...choices, ...change.settings };
    case "except":
    case "unexcept": {
      const subject =
        change.type === "except" ? change.exception.subject : change.subject;
      const others = choices.exceptions.filter(
        (known) => !isSameSubject(known.subject, subject),
      );
      return {
        ...choices,
        exceptions:
          change.type === "except" ? [...others, change.exception] : others,
      };
    }
    case "pin":
    case "unpin":
      return withPins(choices, change);
    case "save-rule":
      return withRule(choices, change);
    case "remove-rule":
      return {
        ...choices,
        customRules: choices.customRules.filter(({ id }) => id !== change.id),
      };
    default:
      return change satisfies never;
  }
}
