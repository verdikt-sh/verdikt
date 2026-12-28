import type { SessionAdditionKind } from "@repo/sdk/session";

import { type Setting, settingsOf } from "~/features/settings/lib/setting";
import { SPACE_ACCOUNTS_ID } from "~/lib/settings-section";

export const AGENT_SETTINGS = settingsOf("agents", {
  "default-effort": {
    title: "Default effort",
    words: "thinking model claude low medium high max",
  },
  "installed-agents": {
    title: "Agents on this device",
    words: "claude code codex version path cli install",
  },
  "claude-accounts": {
    title: "Claude accounts",
    words: "sign in log in email plan terminal add remove",
  },
  "every-session": {
    title: "Every session",
    words: "instructions system prompt text",
  },
});

export const SPACE_ACCOUNT_SETTINGS = settingsOf("agents", {
  [SPACE_ACCOUNTS_ID]: {
    title: "Account of each space",
    words: "claude personal organization sign in",
  },
});

export const ADDITION_SETTINGS: Record<SessionAdditionKind, Setting> =
  settingsOf("agents", {
    "flow-step": { title: "Flow step", words: "instructions prompt text" },
    "flow-change": {
      title: "Changing a flow",
      words: "instructions prompt text",
    },
    "flow-new": {
      title: "Writing a new flow",
      words: "instructions prompt text",
    },
    "tool-change": {
      title: "Changing a tool",
      words: "instructions prompt text",
    },
    "tool-new": {
      title: "Writing a new tool",
      words: "instructions prompt text",
    },
  });
