import { bytesOf } from "@repo/host/command/amounts";
import { mistyped } from "@repo/host/command/command-refusal";
import {
  keepRuleNameSchema,
  sendKindSchema,
  type StorageChoicesChange,
  storageChoicesChangeSchema,
  type StorageScope,
} from "@repo/sdk";

export interface SettingAsked {
  readonly setting: string;
  readonly value: string;
  readonly scope: StorageScope;
}

const HELP = "verdikt help storage set";
const SEND = "send-";
const INHERIT = "inherit";
const FOREVER = "forever";
const DEVICE_SETTINGS = new Set([
  "maxBytes",
  "atLimit",
  "removeAgentFiles",
  "loadOnHover",
]);
const FLAGS = new Map<string, unknown>([
  ["on", true],
  ["off", false],
  ["none", null],
  [FOREVER, null],
]);

function settingNames(): string {
  return [
    ...DEVICE_SETTINGS,
    ...keepRuleNameSchema.options,
    ...sendKindSchema.options.map((kind) => `${SEND}${kind}`),
  ].join(", ");
}

function readingsOf(value: string): unknown[] {
  return [
    value,
    ...(FLAGS.has(value) ? [FLAGS.get(value)] : []),
    ...(/^\d+$/u.test(value) ? [Number(value)] : []),
  ];
}

function changesOf({
  setting,
  value,
  scope,
}: SettingAsked): readonly unknown[] {
  const keep = keepRuleNameSchema.safeParse(setting).data;
  const send = setting.startsWith(SEND)
    ? sendKindSchema.safeParse(setting.slice(SEND.length)).data
    : undefined;
  if (keep === undefined && send === undefined) {
    throw mistyped(`The settings are: ${settingNames()}.`, HELP);
  }
  if (value === INHERIT) {
    return [
      {
        type: "inherit",
        scope,
        keep: keep === undefined ? [] : [keep],
        send: send === undefined ? [] : [send],
      },
    ];
  }
  return readingsOf(value).map((reading) => ({
    type: "choose",
    scope,
    keep: keep === undefined ? {} : { [keep]: reading },
    send: send === undefined ? {} : { [send]: reading },
  }));
}

function deviceChangesOf({
  setting,
  value,
  scope,
}: SettingAsked): readonly unknown[] {
  if (scope !== "default") {
    throw mistyped(`${setting} is set for the whole device.`, HELP);
  }
  const readings =
    setting === "maxBytes" && !FLAGS.has(value)
      ? [bytesOf(value, HELP)]
      : readingsOf(value);
  return readings.map((reading) => ({
    type: "device",
    settings: { [setting]: reading },
  }));
}

export function storageChangeOf(asked: SettingAsked): StorageChoicesChange {
  const changes = DEVICE_SETTINGS.has(asked.setting)
    ? deviceChangesOf(asked)
    : changesOf(asked);
  for (const change of changes) {
    const read = storageChoicesChangeSchema.safeParse(change);
    if (read.success) {
      return read.data;
    }
  }
  throw mistyped(`${asked.setting} does not take "${asked.value}".`, HELP);
}
