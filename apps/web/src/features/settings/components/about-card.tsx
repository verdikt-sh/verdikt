import type { ReleaseChannel } from "@repo/sdk";
import { Link } from "@tanstack/react-router";

import type { ClaudeCodeLookup } from "~/api/claude-code.queries";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { VerdiktLogo } from "~/components/verdikt-logo";
import { SettingsRow } from "~/features/settings/components/settings-row";
import { UpdatesRow } from "~/features/settings/components/updates-row";
import type { UpdateState } from "~/features/settings/hooks/use-update-state";
import { MESSAGES } from "~/lib/messages";

type AboutCardProps = {
  version: string;
  channel: ReleaseChannel;
  claudeCode: ClaudeCodeLookup;
  onCheckAgain: () => void;
  update: UpdateState;
  onCheckNow: () => void;
  onInstall: () => void;
  onMove: () => void;
};

function ClaudeCodeRow({
  claudeCode,
  onCheckAgain,
}: Pick<AboutCardProps, "claudeCode" | "onCheckAgain">) {
  switch (claudeCode.status) {
    case "checking": {
      return (
        <SettingsRow
          title="Claude Code"
          description={MESSAGES["CLAUDE_CODE.LOOKING"].text}
        >
          <Button size="sm" variant="outline" disabled>
            Check again
          </Button>
        </SettingsRow>
      );
    }
    case "failed": {
      const { text, action } = MESSAGES["CLAUDE_CODE.NOT_LOOKED"];
      return (
        <SettingsRow title="Claude Code" description={text}>
          <Button size="sm" variant="outline" onClick={onCheckAgain}>
            {action}
          </Button>
        </SettingsRow>
      );
    }
    case "found": {
      const { path, version } = claudeCode.installation;
      return (
        <SettingsRow
          title="Claude Code"
          description={
            <span className="font-mono text-command">
              {version === null ? path : `${version} · ${path}`}
            </span>
          }
        >
          <Button size="sm" variant="outline" onClick={onCheckAgain}>
            Check again
          </Button>
        </SettingsRow>
      );
    }
    case "missing": {
      return (
        <SettingsRow
          title="Claude Code"
          description={MESSAGES["CLAUDE_CODE.NOT_ON_THIS_MAC"].text}
        >
          <Button size="sm" variant="outline" asChild>
            <Link to="/first-launch">Check again</Link>
          </Button>
        </SettingsRow>
      );
    }
  }
}

export function AboutCard({
  version,
  channel,
  claudeCode,
  onCheckAgain,
  update,
  onCheckNow,
  onInstall,
  onMove,
}: AboutCardProps) {
  return (
    <>
      <div className="mb-6 flex items-center gap-3">
        <VerdiktLogo size="md" />
        <div>
          <div className="text-title">Verdikt</div>
          <div className="text-row-muted">
            Version {version} · {channel} channel
          </div>
        </div>
      </div>
      <Card size="list">
        <ClaudeCodeRow claudeCode={claudeCode} onCheckAgain={onCheckAgain} />
        <UpdatesRow
          update={update}
          onCheckNow={onCheckNow}
          onInstall={onInstall}
          onMove={onMove}
        />
        <SettingsRow
          title="Licence"
          description="MIT. Verdikt runs on your own Claude subscription."
        />
      </Card>
    </>
  );
}
