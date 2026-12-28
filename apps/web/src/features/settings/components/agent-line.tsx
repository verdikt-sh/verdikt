import type { Agent, AgentCapability } from "@repo/sdk";
import type { ReactNode } from "react";

import { type LookedUpAgent, useAgentSignIn } from "~/api/agent.queries";
import { AgentIcon } from "~/components/agent-icon";
import { Button } from "~/components/ui/button";
import { SettingLine } from "~/features/settings/components/setting-line";
import { AGENT_SETTINGS } from "~/features/settings/lib/agent-settings";
import { MESSAGES, messageOf } from "~/lib/messages";

type ShownAgent = LookedUpAgent & { saysSignIn: boolean };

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

function SignInDetail({ looked }: { looked: LookedUpAgent }) {
  const { data: signIn } = useAgentSignIn(looked);
  return (
    <>
      {signIn?.state === "signed-in" && (
        <span className="block">{MESSAGES["AGENTS.SIGNED_IN"].text}</span>
      )}
      {signIn?.state === "signed-out" && signIn.command !== null && (
        <span className="block text-warning">
          {MESSAGES["AGENTS.SIGNED_OUT"].text}{" "}
          <code className="font-mono text-command">{signIn.command}</code>
        </span>
      )}
    </>
  );
}

function FoundDetail({ looked, place }: { looked: ShownAgent; place: string }) {
  const limits = agentLimitsOf(looked.agent);
  return (
    <>
      <Command>{place}</Command>
      {looked.saysSignIn && <SignInDetail looked={looked} />}
      {limits !== null && <span className="block">{limits}</span>}
    </>
  );
}

function detailOf(looked: ShownAgent): ReactNode {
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
          looked={looked}
          place={version === null ? path : `${version} · ${path}`}
        />
      );
    }
    case "missing": {
      return MESSAGES["AGENTS.NOT_ON_THIS_DEVICE"].text;
    }
  }
}

export function AgentLine(looked: ShownAgent) {
  const { agent, lookup, checkAgain } = looked;
  return (
    <SettingLine
      setting={{
        ...AGENT_SETTINGS["installed-agents"],
        title: agent.label,
      }}
      icon={<AgentIcon path={agent.icon} className="size-4" />}
      detail={detailOf(looked)}
    >
      {lookup.status === "failed" ? (
        <Button size="sm" variant="outline" onClick={checkAgain}>
          {MESSAGES["AGENTS.NOT_LOOKED"].action}
        </Button>
      ) : undefined}
    </SettingLine>
  );
}
