import { Link } from "@tanstack/react-router";

import type { ClaudeCodeLookup } from "~/api/claude-code.queries";
import { Button } from "~/components/ui/button";
import { SettingLine } from "~/features/settings/components/setting-line";
import { AGENT_SETTINGS } from "~/features/settings/lib/agent-settings";
import { MESSAGES } from "~/lib/messages";

const SETTING = AGENT_SETTINGS["claude-code"];

type ClaudeCodeLineProps = {
  claudeCode: ClaudeCodeLookup;
  onCheckAgain: () => void;
};

export function ClaudeCodeLine({
  claudeCode,
  onCheckAgain,
}: ClaudeCodeLineProps) {
  switch (claudeCode.status) {
    case "checking": {
      return (
        <SettingLine
          setting={SETTING}
          detail={MESSAGES["CLAUDE_CODE.LOOKING"].text}
        >
          <Button size="sm" variant="outline" disabled>
            Check again
          </Button>
        </SettingLine>
      );
    }
    case "failed": {
      const { text, action } = MESSAGES["CLAUDE_CODE.NOT_LOOKED"];
      return (
        <SettingLine setting={SETTING} detail={text}>
          <Button size="sm" variant="outline" onClick={onCheckAgain}>
            {action}
          </Button>
        </SettingLine>
      );
    }
    case "found": {
      const { path, version } = claudeCode.installation;
      return (
        <SettingLine
          setting={SETTING}
          detail={
            <span
              title={path}
              className="block truncate font-mono text-command"
            >
              {version === null ? path : `${version} · ${path}`}
            </span>
          }
        >
          <Button size="sm" variant="outline" onClick={onCheckAgain}>
            Check again
          </Button>
        </SettingLine>
      );
    }
    case "missing": {
      return (
        <SettingLine
          setting={SETTING}
          detail={MESSAGES["CLAUDE_CODE.NOT_ON_THIS_MAC"].text}
        >
          <Button size="sm" variant="outline" asChild>
            <Link to="/first-launch">Check again</Link>
          </Button>
        </SettingLine>
      );
    }
  }
}
