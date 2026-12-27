import type { OccurrenceDetail } from "@repo/sdk";

import type { AutomationCode } from "~/lib/automation-messages";
import { formatCounted, formatNames } from "~/lib/format";
import { type MessageValues, messageOf } from "~/lib/messages";
import type { Message } from "~/lib/page-messages";
import { THIS_DEVICE } from "~/lib/secret-place";

type Questions = OccurrenceDetail["questions"];

type Hold = NonNullable<NonNullable<OccurrenceDetail["occurrence"]>["hold"]>;

export type HeldAbout = {
  hold: Hold | null;
  questions: Questions;
  flow: string;
  secretInputs: readonly string[];
  approvedBefore: boolean;
};

export type HeldRemedy = "settings" | "edit" | null;

const SCRIPT = { one: "script", other: "scripts" };

function keptByAutomation({
  hold,
  secretInputs,
}: Pick<HeldAbout, "hold" | "secretInputs">): boolean {
  return hold?.secrets.some((name) => secretInputs.includes(name)) ?? false;
}

function codeOf({
  hold,
  questions,
  approvedBefore,
  secretInputs,
}: HeldAbout): AutomationCode {
  if (questions.length > 0) {
    if (approvedBefore) {
      return "HELD.CHANGED_AGAIN";
    }
    if (questions.length > 1) {
      return "HELD.SCRIPTS";
    }
    return questions[0]?.reason === "changed" ? "HELD.CHANGED" : "HELD.NEW";
  }
  switch (hold?.reason) {
    case "scripts":
      return "HELD.NOTHING_LEFT";
    case "command":
      return "HELD.COMMAND";
    case "secret":
      return keptByAutomation({ hold, secretInputs })
        ? "HELD.SECRET_INPUT"
        : "HELD.SECRET";
    case "sign-in":
      return "HELD.SIGN_IN";
    case "model":
      return "HELD.MODEL";
    case "error":
    case undefined:
      return "HELD.ERROR";
  }
}

function valuesOf({ hold, questions, flow }: HeldAbout): MessageValues {
  return {
    scripts: formatCounted(questions.length, SCRIPT),
    command: formatNames(hold?.commands ?? []),
    secret: formatNames(hold?.secrets ?? []),
    server: formatNames(hold?.servers ?? []),
    device: THIS_DEVICE.device,
    keyring: THIS_DEVICE.keyring,
    flow,
  };
}

export function heldWords(about: HeldAbout): {
  text: string;
  detail: string;
  action: string;
} {
  const message: Message = messageOf(codeOf(about), valuesOf(about));
  const { text, detail, action } = message;
  return {
    text,
    detail: detail ?? about.hold?.problem ?? "",
    action: action ?? "",
  };
}

export function remedyOf(about: HeldAbout): HeldRemedy {
  if (about.questions.length > 0 || about.hold?.reason !== "secret") {
    return null;
  }
  return keptByAutomation(about) ? "edit" : "settings";
}
