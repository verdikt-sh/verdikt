import { fromCard } from "@repo/host/command/card-runner";
import type { RunnersOf } from "@repo/host/command/command-plan";
import { refuseFlowConversation } from "@repo/host/command/flow-conversation-session";
import { renamed } from "@repo/host/command/renamed";
import { SessionConversationRunner } from "@repo/host/command/runners/session/session-conversation.runner";
import { SessionDownloadRunner } from "@repo/host/command/runners/session/session-download.runner";
import { SessionInstructionRunner } from "@repo/host/command/runners/session/session-instruction.runner";
import { SessionInterruptRunner } from "@repo/host/command/runners/session/session-interrupt.runner";
import { SessionListRunner } from "@repo/host/command/runners/session/session-list.runner";
import { SessionNewRunner } from "@repo/host/command/runners/session/session-new.runner";
import { SessionOnRunner } from "@repo/host/command/runners/session/session-on.runner";
import { SessionPressRunner } from "@repo/host/command/runners/session/session-press.runner";
import { SessionRestoreRunner } from "@repo/host/command/runners/session/session-restore.runner";
import { SessionScreenRunner } from "@repo/host/command/runners/session/session-screen.runner";
import { SessionSendRunner } from "@repo/host/command/runners/session/session-send.runner";

export const sessionRunners: RunnersOf<"session"> = {
  "session new": new SessionNewRunner(),
  "session on": new SessionOnRunner(),
  "session off": fromCard("session off"),
  "session rename": fromCard("session rename", { after: renamed("session") }),
  "session mark-unread": fromCard("session mark-unread"),
  "session mark-read": fromCard("session mark-read"),
  "session send": new SessionSendRunner(),
  "session interrupt": new SessionInterruptRunner(),
  "session press": new SessionPressRunner(),
  "session archive": fromCard("session archive", {
    before: refuseFlowConversation,
  }),
  "session restore": new SessionRestoreRunner(),
  "session list": new SessionListRunner(),
  "session instruction": new SessionInstructionRunner(),
  "session conversation": new SessionConversationRunner(),
  "session download": new SessionDownloadRunner(),
  "session screen": new SessionScreenRunner(),
};
