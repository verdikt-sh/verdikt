import type {
  DeviceStorageChoices,
  OrganisationSendRules,
  ScopeSettings,
  SendKind,
  SendRule,
  StorageChoicesChange,
} from "@repo/sdk";
import { resolveSend, SEND_KINDS, type SendRules } from "@repo/sdk/send-rule";

import { sendsByDefault } from "~/features/settings/lib/storage-change";
import { ITEMS } from "~/features/settings/lib/stored-item-words";
import { formatCounted, formatNames, formatStoredBytes } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";
import { choicesIn, COMMENTS_STILL_GO, type SentKind } from "~/lib/sent-kinds";
import { DEFAULT_SCOPE } from "~/lib/storage-search";

export type NameOfScope = (scope: string) => string;

const MEMBER_DECIDES: SendRules = Object.fromEntries(
  SEND_KINDS.map((kind) => [kind, "choice"]),
);

type SendChoice = "default" | "send" | "keep";

export function isOrganisationScope(scope: string): boolean {
  return scope !== DEFAULT_SCOPE && scope !== "personal";
}

function sendOf(settings: ScopeSettings, kind: SendKind) {
  return settings.sends.find((answer) => answer.kind === kind) ?? null;
}

export function sendsIn(settings: ScopeSettings, kind: SendKind): boolean {
  return sendOf(settings, kind)?.sends === true;
}

function areRulesUnread({ sends }: ScopeSettings): boolean {
  return sends.some(
    ({ rule, decidedBy }) => decidedBy === "unreadable" && rule !== "choice",
  );
}

export function sendRuleIn(
  settings: ScopeSettings,
  kind: SendKind,
): SendRule | "unread" {
  return areRulesUnread(settings)
    ? "unread"
    : (sendOf(settings, kind)?.rule ?? "choice");
}

export function heldText(
  kind: SendKind,
  {
    settings,
    rules,
    name,
  }: {
    settings: ScopeSettings;
    rules: OrganisationSendRules | null;
    name: string;
  },
): string | null {
  const known = rules?.rules.find((one) => one.kind === kind);
  if (!(known ?? sendOf(settings, kind))?.isFull) {
    return null;
  }
  const { count, bytes } = known?.held ?? { count: 0, bytes: null };
  if (count === 0) {
    return messageOf("DEVICE_STORAGE.SERVER_FULL", {
      device: THIS_DEVICE.device,
      organisation: name,
    }).text;
  }
  const amount =
    bytes === null ? formatCounted(count, ITEMS) : formatStoredBytes(bytes);
  const waits = bytes === null && count === 1 ? "waits" : "wait";
  return messageOf("DEVICE_STORAGE.WAITS_SERVER_FULL", {
    waiting: `${amount} ${waits}`,
    organisation: name,
  }).text;
}

export function defaultSendDetail(
  { kind, detail }: SentKind,
  {
    defaults,
    choices,
    nameOf,
  }: {
    defaults: ScopeSettings;
    choices: DeviceStorageChoices;
    nameOf: NameOfScope;
  },
): string {
  const organisations = choices.scopes.filter(({ scope }) =>
    isOrganisationScope(scope),
  );
  const ruledBy = (rule: SendRule): string[] =>
    organisations
      .filter((settings) => sendRuleIn(settings, kind) === rule)
      .map(({ scope }) => nameOf(scope));
  const required = ruledBy("required");
  const refused = ruledBy("never");
  const own = organisations
    .filter(
      (settings) =>
        sendRuleIn(settings, kind) === "choice" &&
        settings.chosenSend.some((chosen) => chosen.kind === kind),
    )
    .map(({ scope }) => nameOf(scope));
  return [
    detail,
    required.length > 0 ? `Required by ${formatNames(required)}.` : "",
    refused.length > 0 ? `Not accepted by ${formatNames(refused)}.` : "",
    own.length > 0 ? `You chose otherwise for ${formatNames(own)}.` : "",
    kind === "documents" && !sendsByDefault(defaults, kind)
      ? COMMENTS_STILL_GO
      : "",
  ]
    .filter((sentence) => sentence !== "")
    .join(" ");
}

export function organisationSendDetail(
  { kind, detail }: SentKind,
  settings: ScopeSettings,
): string {
  if (areRulesUnread(settings)) {
    return detail;
  }
  if (sendOf(settings, kind)?.decidedBy === "needs") {
    return "Needs Conversations.";
  }
  return kind === "documents" && !sendsIn(settings, kind)
    ? `${detail} ${COMMENTS_STILL_GO}`
    : detail;
}

export function isSentByDefault(
  defaults: ScopeSettings,
  kind: SendKind,
): boolean {
  return resolveSend({
    kind,
    isPersonal: false,
    rules: MEMBER_DECIDES,
    own: {},
    defaults: choicesIn(defaults),
  }).sends;
}

export function sendChoiceIn(
  settings: ScopeSettings,
  kind: SendKind,
): SendChoice {
  const chosen = settings.chosenSend.find((send) => send.kind === kind);
  if (chosen === undefined) {
    return "default";
  }
  return chosen.sends ? "send" : "keep";
}

export function sendChoices(
  defaults: ScopeSettings,
  kind: SendKind,
): readonly { id: SendChoice; label: string }[] {
  const byDefault = sendsByDefault(defaults, kind) ? "Send" : "Do not send";
  return [
    { id: "default", label: `Default (${byDefault})` },
    { id: "send", label: "Send" },
    { id: "keep", label: "Do not send" },
  ];
}

export function sendChange(
  scope: string,
  { kind, choice }: { kind: SendKind; choice: SendChoice },
): StorageChoicesChange {
  return choice === "default"
    ? { type: "inherit", scope, keep: [], send: [kind] }
    : {
        type: "choose",
        scope,
        keep: {},
        send: { [kind]: choice === "send" },
      };
}
