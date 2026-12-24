import type { SecretRefusal, SecretSet } from "@repo/sdk";

import { formatCount } from "~/lib/format";
import { type MessageCode, messageOf } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

export type SecretNotSet = {
  state: Exclude<SecretSet["state"], "set">;
  refusal: SecretSet["refusal"];
};

const REFUSALS = {
  name: "SECRET.NAME",
  short: "SECRET.SHORT",
  flows: "SECRET.FLOWS",
} as const satisfies Record<SecretRefusal, MessageCode>;

const NOT_SET = {
  refused: "SECRET.NOT_SAVED",
  "no-place": "SECRET.NO_PLACE",
  unreadable: "SECRET.UNREADABLE_NOT_SAVED",
  unwritable: "SECRET.NOT_SAVED",
} as const satisfies Record<SecretNotSet["state"], MessageCode>;

export function notSetOf(result: SecretSet): SecretNotSet | null {
  return result.state === "set"
    ? null
    : { state: result.state, refusal: result.refusal };
}

function notSetCodeOf(result: SecretNotSet): MessageCode {
  return result.refusal === null
    ? NOT_SET[result.state]
    : REFUSALS[result.refusal];
}

export function notSetTextOf(result: SecretNotSet, shortest: number): string {
  return messageOf(notSetCodeOf(result), {
    shortest: formatCount(shortest),
    device: THIS_DEVICE.device,
    keyring: THIS_DEVICE.keyring,
  }).text;
}
