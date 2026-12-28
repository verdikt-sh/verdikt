import type { Agent } from "@repo/sdk";
import { Plus } from "lucide-react";
import type { Ref } from "react";

import { AgentIcon } from "~/components/agent-icon";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { newAccountKeyOf } from "~/hooks/use-account-sign-ins";
import { useSignInAccount } from "~/hooks/use-sign-in-account";

type AddAccountProps = {
  agents: readonly Agent[];
  buttonRef: Ref<HTMLButtonElement>;
};

function useAddition(agent: Agent): { locked: boolean; begin: () => void } {
  const { signIn, onBegin } = useSignInAccount({
    key: newAccountKeyOf(agent.id),
    agent: agent.id,
  });
  return { locked: signIn !== null, begin: onBegin };
}

export function AddAccount({ agents, buttonRef }: AddAccountProps) {
  const [only, another] = agents;
  if (only === undefined) {
    return null;
  }
  if (another === undefined) {
    return <AddButton agent={only} buttonRef={buttonRef} />;
  }
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button ref={buttonRef} variant="outline" size="sm">
          <Plus aria-hidden="true" />
          Add account
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" size="compact" className="w-48">
        {agents.map((agent) => (
          <AddItem key={agent.id} agent={agent} />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AddButton({
  agent,
  buttonRef,
}: {
  agent: Agent;
  buttonRef: Ref<HTMLButtonElement>;
}) {
  const { locked, begin } = useAddition(agent);
  return (
    <Button
      ref={buttonRef}
      variant="outline"
      size="sm"
      aria-disabled={locked}
      onClick={() => {
        if (!locked) {
          begin();
        }
      }}
    >
      <Plus aria-hidden="true" />
      Add account
    </Button>
  );
}

function AddItem({ agent }: { agent: Agent }) {
  const { locked, begin } = useAddition(agent);
  return (
    <DropdownMenuItem disabled={locked} onSelect={begin}>
      <AgentIcon path={agent.icon} />
      {agent.label}
    </DropdownMenuItem>
  );
}
