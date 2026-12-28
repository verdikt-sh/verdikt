import type { LookedUpAgent } from "~/api/agent.queries";
import { Button } from "~/components/ui/button";
import { SettingLine } from "~/features/settings/components/setting-line";
import { AGENT_SETTINGS } from "~/features/settings/lib/agent-settings";
import { MESSAGES, messageOf } from "~/lib/messages";

export function AgentLine({
  agent: { label, installCommand },
  lookup,
  checkAgain,
}: LookedUpAgent) {
  const setting = { ...AGENT_SETTINGS["installed-agents"], title: label };
  switch (lookup.status) {
    case "checking": {
      return (
        <SettingLine
          setting={setting}
          detail={messageOf("AGENTS.LOOKING_FOR_ONE", { agent: label }).text}
        >
          <Button size="sm" variant="outline" disabled>
            Check again
          </Button>
        </SettingLine>
      );
    }
    case "failed": {
      const { text, action } = messageOf("AGENTS.NOT_LOOKED", { agent: label });
      return (
        <SettingLine setting={setting} detail={text}>
          <Button size="sm" variant="outline" onClick={checkAgain}>
            {action}
          </Button>
        </SettingLine>
      );
    }
    case "found": {
      const { path, version } = lookup.installation;
      return (
        <SettingLine
          setting={setting}
          detail={
            <span
              title={path}
              className="block truncate font-mono text-command"
            >
              {version === null ? path : `${version} · ${path}`}
            </span>
          }
        >
          <Button size="sm" variant="outline" onClick={checkAgain}>
            Check again
          </Button>
        </SettingLine>
      );
    }
    case "missing": {
      return (
        <SettingLine
          setting={setting}
          detail={
            <>
              {MESSAGES["AGENTS.NOT_ON_THIS_DEVICE"].text}
              <span
                title={installCommand}
                className="block truncate font-mono text-command"
              >
                {installCommand}
              </span>
            </>
          }
        >
          <Button size="sm" variant="outline" onClick={checkAgain}>
            Check again
          </Button>
        </SettingLine>
      );
    }
  }
}
