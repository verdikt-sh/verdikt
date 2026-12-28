import type { ExceptionCode } from "@repo/sdk/exception-codes";

import type { Message } from "~/lib/page-messages";

export const COMMAND_INSTALL_MESSAGES = {
  "COMMAND_INSTALL.IN_THE_WAY": {
    text: "Another program already has this name in your terminal.",
  },
  "COMMAND_INSTALL.NOT_WRITTEN": {
    text: "Verdikt cannot write in this folder.",
  },
  "COMMAND_INSTALL.UNAVAILABLE": {
    text: "This copy of Verdikt has no command to install.",
  },
} as const satisfies Partial<Record<ExceptionCode, Message>>;
