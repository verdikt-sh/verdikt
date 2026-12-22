import type { Repo } from "@repo/sdk";
import { useState } from "react";

import { useOpenAgentFile } from "~/api/repo.mutations";
import { useAgentFiles, useRepos } from "~/api/repo.queries";
import { PageSection } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { formatCounted } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";

const TITLE = "From the project";
const DESCRIPTION = "read by the agent itself, not by Verdikt";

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
    return (
      <p className="text-row-muted">
        {MESSAGES["AGENT_FILES.NOT_LOADED"].text}
      </p>
    );
  }
  if (files.data.files.length === 0) {
    return (
      <p className="text-row-muted">
        {repo.name} has no AGENTS.md or CLAUDE.md.
      </p>
    );
  }
  return (
    <>
      <ul className="flex flex-col gap-2">
        {files.data.files.map(({ path, lines }) => (
          <li key={path}>
            <Card size="list">
              <div className="flex min-h-12 items-center gap-3 px-4 py-2">
                <span className="font-mono text-item-title">{path}</span>
                <span className="min-w-0 flex-1 truncate text-item-detail-muted">
                  {formatCounted(lines, { one: "line", other: "lines" })}
                </span>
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
              </div>
            </Card>
          </li>
        ))}
      </ul>
      <p className="mt-2 text-note-muted">
        Read only. To change what agents read in this project, edit these files.
      </p>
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
    <PageSection
      title={TITLE}
      description={DESCRIPTION}
      action={
        repo !== undefined ? (
          <RepoPicker repos={list} repoId={repo.id} onPick={setPicked} />
        ) : undefined
      }
    >
      {repos.isPending && <LoadingIndicator />}
      {repos.isError && (
        <p className="text-row-muted">
          {MESSAGES["AGENT_FILES.NOT_LOADED"].text}
        </p>
      )}
      {repos.isSuccess && repo === undefined && (
        <p className="text-row-muted">
          Add a repo to list the files its agents read.
        </p>
      )}
      {repo !== undefined && (
        <RepoFiles repo={repo} onOpenFailed={onOpenFailed} />
      )}
    </PageSection>
  );
}
