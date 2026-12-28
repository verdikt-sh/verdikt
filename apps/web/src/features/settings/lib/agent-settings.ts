import type { SessionAdditionKind } from "@repo/sdk/session";

import { type Setting, settingsOf } from "~/features/settings/lib/setting";
import { AGENT_SEARCH_WORDS } from "~/lib/agents";
import { SPACE_ACCOUNTS_ID } from "~/lib/settings-section";

export const AGENT_SETTINGS = settingsOf("agents", {
  "default-agent": {
    title: "Default agent",
    words: `${AGENT_SEARCH_WORDS} flow step automation command provider`,
  },
  "add-agent": {
    title: "Add an agent",
    words: `${AGENT_SEARCH_WORDS} install cli provider missing`,
  },
  "default-effort": {
    title: "Default effort",
    words: `${AGENT_SEARCH_WORDS} thinking model low medium high max ultra persistent`,
  },
  "installed-agents": {
    title: "Agents on this device",
    words: `${AGENT_SEARCH_WORDS} version path cli install`,
  },
  "agent-accounts": {
    title: "Agent accounts",
    words: `${AGENT_SEARCH_WORDS} sign in log in email plan terminal add remove`,
  },
  "every-session": {
    title: "Every session",
    words: "instructions system prompt text",
  },
});

export const SPACE_ACCOUNT_SETTINGS = settingsOf("agents", {
  [SPACE_ACCOUNTS_ID]: {
    title: "Account of each space",
    words: `${AGENT_SEARCH_WORDS} personal organization sign in`,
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
