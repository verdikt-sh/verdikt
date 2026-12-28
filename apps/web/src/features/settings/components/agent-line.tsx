import type { Agent, AgentCapability } from "@repo/sdk";
import type { ReactNode } from "react";

import { type LookedUpAgent, useAgentSignIn } from "~/api/agent.queries";
import { AgentIcon } from "~/components/agent-icon";
import { Button } from "~/components/ui/button";
import { SettingLine } from "~/features/settings/components/setting-line";
import { AGENT_SETTINGS } from "~/features/settings/lib/agent-settings";
import { MESSAGES, messageOf } from "~/lib/messages";

const LIMITS: readonly { capability: AgentCapability; text: string }[] = [
  { capability: "skills", text: "Its skills are not listed." },
  {
    capability: "locks-folder",
    text: "It cannot open a task you picked up from someone else.",
  },
  {
    capability: "accounts",
    text: "It uses the one account it is signed in to.",
  },
];

function agentLimitsOf({ capabilities }: Agent): string | null {
  const limits = LIMITS.filter(
    ({ capability }) => !capabilities.includes(capability),
  ).map(({ text }) => text);
  return limits.length === 0 ? null : limits.join(" ");
}

function Command({ children }: { children: string }) {
  return (
    <span title={children} className="block truncate font-mono text-command">
      {children}
    </span>
  );
}

function FoundDetail(found: LookedUpAgent & { place: string }) {
  const { data: signIn } = useAgentSignIn(found);
  const limits = agentLimitsOf(found.agent);
  return (
    <>
      <Command>{found.place}</Command>
      {signIn?.state === "signed-in" && (
        <span className="block">{MESSAGES["AGENTS.SIGNED_IN"].text}</span>
      )}
      {signIn?.state === "signed-out" && signIn.command !== null && (
        <span className="block text-warning">
          {MESSAGES["AGENTS.SIGNED_OUT"].text}{" "}
          <code className="font-mono text-command">{signIn.command}</code>
        </span>
      )}
      {limits !== null && <span className="block">{limits}</span>}
    </>
  );
}

function detailOf(looked: LookedUpAgent): ReactNode {
  const { agent, lookup } = looked;
  switch (lookup.status) {
    case "checking": {
      return messageOf("AGENTS.LOOKING_FOR_ONE", { agent: agent.label }).text;
    }
    case "failed": {
      return messageOf("AGENTS.NOT_LOOKED", { agent: agent.label }).text;
    }
    case "found": {
      const { path, version } = lookup.installation;
      return (
        <FoundDetail
          {...looked}
          place={version === null ? path : `${version} · ${path}`}
        />
      );
    }
    case "missing": {
      return (
        <>
          {MESSAGES["AGENTS.NOT_ON_THIS_DEVICE"].text}
          <Command>{agent.installCommand}</Command>
        </>
      );
    }
  }
}

export function AgentLine(looked: LookedUpAgent) {
  const { agent, lookup, checkAgain } = looked;
  const signIn = useAgentSignIn(looked);
  return (
    <SettingLine
      setting={{
        ...AGENT_SETTINGS["installed-agents"],
        title: agent.label,
      }}
      icon={<AgentIcon path={agent.icon} className="size-4" />}
      detail={detailOf(looked)}
    >
      <Button
        size="sm"
        variant="outline"
        disabled={lookup.status === "checking"}
        onClick={() => {
          checkAgain();
          if (signIn.data !== undefined) {
            void signIn.refetch();
          }
        }}
      >
        {MESSAGES["AGENTS.NOT_LOOKED"].action}
      </Button>
    </SettingLine>
  );
}
