import type { TrustedRepo, TrustedRepos as Trusted } from "@repo/sdk";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { formatCounted } from "~/lib/format";
import { scriptFileName } from "~/lib/script-file";

type TrustedRow = Omit<TrustedRepo, "repoId"> & { repoId: string | null };

type OnRevoke = (repoId: string | null) => void;

const FLOW_SCRIPT = { one: "flow script", other: "flow scripts" };
const MCP_SERVER = { one: "MCP server", other: "MCP servers" };

function rowsOf({ repos, personalMcpServers }: Trusted): TrustedRow[] {
  return personalMcpServers.length === 0
    ? repos
    : [
        ...repos,
        {
          repoId: null,
          name: "Personal",
          scripts: [],
          flowScripts: [],
          mcpServers: personalMcpServers,
        },
      ];
}

function trustOf(repo: TrustedRow): string {
  const { flowScripts, mcpServers } = repo;
  const trusted = [
    ...repo.scripts.map(scriptFileName),
    ...(flowScripts.length === 0
      ? []
      : [formatCounted(flowScripts.length, FLOW_SCRIPT)]),
    ...(mcpServers.length === 0
      ? []
      : [formatCounted(mcpServers.length, MCP_SERVER)]),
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

export function TrustedRepos({
  trusted,
  onRevoke,
}: {
  trusted: Trusted;
  onRevoke: OnRevoke;
}) {
  const rows = rowsOf(trusted);
  return (
    <div data-trusted-repos tabIndex={-1}>
      {rows.length === 0 ? (
        <p className="text-row-muted">No repository trusted yet.</p>
      ) : (
        <TrustedRepoList rows={rows} onRevoke={onRevoke} />
      )}
    </div>
  );
}

function TrustedRepoList({
  rows,
  onRevoke,
}: {
  rows: TrustedRow[];
  onRevoke: OnRevoke;
}) {
  return (
    <Card size="list" role="list" aria-label="Repositories you trust">
      {rows.map((repo) => (
        <div
          role="listitem"
          tabIndex={-1}
          key={repo.repoId ?? "personal"}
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
                className="mt-1.5 truncate font-mono text-note-muted"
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
