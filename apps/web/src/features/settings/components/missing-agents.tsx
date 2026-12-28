import type { Agent } from "@repo/sdk";

import { AgentIcon } from "~/components/agent-icon";
import { CopyInstallCommand } from "~/components/copy-install-command";
import { Button } from "~/components/ui/button";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { AGENT_SETTINGS } from "~/features/settings/lib/agent-settings";
import { MESSAGES } from "~/lib/messages";
import { notify } from "~/lib/notify";

export function MissingAgents({
  agents,
  looking,
  onCheckAgain,
}: {
  agents: readonly Agent[];
  looking: boolean;
  onCheckAgain: () => void;
}) {
  return (
    <SettingGroup
      setting={AGENT_SETTINGS["add-agent"]}
      note="Verdikt finds it by itself once it is installed"
      action={
        <Button
          size="sm"
          variant="ghost-muted"
          disabled={looking}
          onClick={onCheckAgain}
        >
          {MESSAGES["AGENTS.NOT_LOOKED"].action}
        </Button>
      }
    >
      {agents.map(({ id, label, icon, installCommand }) => (
        <SettingLine
          key={id}
          title={label}
          icon={<AgentIcon path={icon} className="size-4" />}
        >
          <code
            title={installCommand}
            className="min-w-0 truncate font-mono text-note-muted"
          >
            {installCommand}
          </code>
          <CopyInstallCommand
            agent={label}
            command={installCommand}
            onCopied={() => {
              notify("INSTALL_COMMAND.COPIED");
            }}
          />
        </SettingLine>
      ))}
    </SettingGroup>
  );
}
