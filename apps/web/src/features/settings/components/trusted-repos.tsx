import type { TrustedRepo } from "@repo/sdk";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { scriptFileName } from "~/lib/script-file";

type TrustedReposProps = {
  repos: TrustedRepo[];
  onRevoke: (repoId: string) => void;
};

function counted(count: number, noun: string): string[] {
  if (count === 0) return [];
  return [`${count} ${noun}${count === 1 ? "" : "s"}`];
}

function trustOf(repo: TrustedRepo): string {
  const trusted = [
    ...repo.scripts.map(scriptFileName),
    ...counted(repo.flowScripts.length, "flow script"),
    ...counted(repo.mcpServers.length, "MCP server"),
  ];
  return `Trusted · ${trusted.join(", ")}`;
}

function focusAfterRevoke(button: HTMLElement): void {
  const row = button.closest<HTMLElement>('[role="listitem"]');
  const next =
    row?.nextElementSibling ??
    row?.previousElementSibling ??
    button.closest("[data-trusted-repos]");
  if (next instanceof HTMLElement) next.focus();
}

export function TrustedRepos({ repos, onRevoke }: TrustedReposProps) {
  return (
    <div data-trusted-repos tabIndex={-1}>
      {repos.length === 0 ? (
        <p className="text-row-muted">No repository trusted yet.</p>
      ) : (
        <TrustedRepoList repos={repos} onRevoke={onRevoke} />
      )}
    </div>
  );
}

function TrustedRepoList({ repos, onRevoke }: TrustedReposProps) {
  return (
    <Card size="list" role="list" aria-label="Repositories you trust">
      {repos.map((repo) => (
        <div
          role="listitem"
          tabIndex={-1}
          key={repo.repoId}
          className="flex min-h-16 items-center gap-4 px-4 py-2.5"
        >
          <div className="min-w-0 flex-1">
            <div className="truncate font-mono text-row font-medium">
              {repo.name}
            </div>
            <div className="mt-0.5 text-item-detail-muted">{trustOf(repo)}</div>
            {[...repo.flowScripts, ...repo.mcpServers].map((path) => (
              <div
                key={path}
                className="mt-1 truncate font-mono text-item-detail-muted"
                title={path}
              >
                {path}
              </div>
            ))}
          </div>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Revoke ${repo.name}`}
            onClick={(event) => {
              focusAfterRevoke(event.currentTarget);
              onRevoke(repo.repoId);
            }}
          >
            Revoke
          </Button>
        </div>
      ))}
    </Card>
  );
}
