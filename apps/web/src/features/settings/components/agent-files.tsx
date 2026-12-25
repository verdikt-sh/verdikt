import type { Repo } from "@repo/sdk";
import { useState } from "react";

import { useOpenAgentFile } from "~/api/repo.mutations";
import { useAgentFiles, useRepos } from "~/api/repo.queries";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { AGENT_SETTINGS } from "~/features/settings/lib/agent-settings";
import { formatCounted } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";

function RepoPicker({
  repos,
  repoId,
  onPick,
}: {
  repos: readonly Repo[];
  repoId: string;
  onPick: (repoId: string) => void;
}) {
  return (
    <Select value={repoId} onValueChange={onPick}>
      <SelectTrigger size="sm" aria-label="Repo">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="end">
        {repos.map((repo) => (
          <SelectItem key={repo.id} value={repo.id}>
            {repo.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function RepoFiles({
  repo,
  onOpenFailed,
}: {
  repo: Repo;
  onOpenFailed: (error: Error) => void;
}) {
  const files = useAgentFiles(repo.id);
  const openFile = useOpenAgentFile();
  if (files.isPending) {
    return <LoadingIndicator />;
  }
  if (files.isError) {
    return <SettingNote>{MESSAGES["AGENT_FILES.NOT_LOADED"].text}</SettingNote>;
  }
  if (files.data.files.length === 0) {
    return (
      <SettingNote>{repo.name} has no AGENTS.md or CLAUDE.md.</SettingNote>
    );
  }
  return (
    <>
      <ul className="divide-y divide-border/60">
        {files.data.files.map(({ path, lines }) => (
          <li key={path}>
            <SettingLine
              title={<span className="font-mono">{path}</span>}
              detail={formatCounted(lines, { one: "line", other: "lines" })}
            >
              <Button
                variant="outline"
                size="sm"
                aria-label={`Open ${path} in editor`}
                onClick={() => {
                  openFile.mutate(
                    { repoId: repo.id, path },
                    { onError: onOpenFailed },
                  );
                }}
              >
                Open in editor
              </Button>
            </SettingLine>
          </li>
        ))}
      </ul>
      <SettingNote>
        Read only. To change what agents read in this project, edit these files.
      </SettingNote>
    </>
  );
}

export function AgentFiles({
  onOpenFailed,
}: {
  onOpenFailed: (error: Error) => void;
}) {
  const repos = useRepos();
  const [picked, setPicked] = useState<string | null>(null);
  const list = repos.data?.repos ?? [];
  const repo = list.find(({ id }) => id === picked) ?? list[0];
  return (
    <SettingGroup
      setting={AGENT_SETTINGS["project-files"]}
      note="read by the agent itself, not by Verdikt"
      action={
        repo !== undefined ? (
          <RepoPicker repos={list} repoId={repo.id} onPick={setPicked} />
        ) : undefined
      }
    >
      {repos.isPending && <LoadingIndicator />}
      {repos.isError && (
        <SettingNote>{MESSAGES["AGENT_FILES.NOT_LOADED"].text}</SettingNote>
      )}
      {repos.isSuccess && repo === undefined && (
        <SettingNote>Add a repo to list the files its agents read.</SettingNote>
      )}
      {repo !== undefined && (
        <RepoFiles repo={repo} onOpenFailed={onOpenFailed} />
      )}
    </SettingGroup>
  );
}
