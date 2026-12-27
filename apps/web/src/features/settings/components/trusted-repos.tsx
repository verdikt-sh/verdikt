import type { TrustedRepo, TrustedRepos as Trusted } from "@repo/sdk";
import { useRef } from "react";

import { Button } from "~/components/ui/button";
import { SettingNote } from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { SCRIPT_SETTINGS } from "~/features/settings/lib/script-settings";
import { formatCounted } from "~/lib/format";
import { scriptFileName } from "~/lib/script-file";

type TrustedRow = Omit<TrustedRepo, "repoId"> & { repoId: string | null };

const FLOW = { one: "flow with its tools", other: "flows with their tools" };
const FLOW_SCRIPT = { one: "flow script", other: "flow scripts" };
const TOOL = { one: "tool", other: "tools" };
const MCP_SERVER = { one: "MCP server", other: "MCP servers" };

function rowsOf({
  repos,
  personalFlows,
  personalTools,
  personalMcpServers,
}: Trusted): TrustedRow[] {
  return personalFlows.length === 0 &&
    personalTools.length === 0 &&
    personalMcpServers.length === 0
    ? repos
    : [
        ...repos,
        {
          repoId: null,
          name: "Personal",
          scripts: [],
          flows: personalFlows,
          flowScripts: [],
          tools: personalTools,
          mcpServers: personalMcpServers,
        },
      ];
}

function countsOf({
  flows,
  flowScripts,
  tools,
  mcpServers,
}: TrustedRow): string[] {
  return [
    ...(flows.length === 0 ? [] : [formatCounted(flows.length, FLOW)]),
    ...(flowScripts.length === 0
      ? []
      : [formatCounted(flowScripts.length, FLOW_SCRIPT)]),
    ...(tools.length === 0 ? [] : [formatCounted(tools.length, TOOL)]),
    ...(mcpServers.length === 0
      ? []
      : [formatCounted(mcpServers.length, MCP_SERVER)]),
  ];
}

function TrustedNames({
  names,
  label,
}: {
  names: readonly string[];
  label: string;
}) {
  return names.length === 0 ? null : (
    <div role="group" aria-label={label}>
      {names.map((name) => (
        <div key={name} className="mt-0.5 font-mono text-command wrap-anywhere">
          {name}
        </div>
      ))}
    </div>
  );
}

function TrustedDetail({ row }: { row: TrustedRow }) {
  const names = row.scripts.map(scriptFileName).join(", ");
  const counts = countsOf(row).join(", ");
  return (
    <>
      <div>
        <span className="font-mono text-command">{names}</span>
        {names !== "" && counts !== "" && ", "}
        {counts}
      </div>
      <div className="flex flex-col gap-1.5">
        <TrustedNames
          names={row.flows.map((flow) => `/${flow}`)}
          label="Flows with their tools"
        />
        <TrustedNames names={row.flowScripts} label="Flow scripts" />
        <TrustedNames names={row.tools} label="Tools" />
        <TrustedNames names={row.mcpServers} label="MCP servers" />
      </div>
    </>
  );
}

export function TrustedRepos({
  trusted,
  onRevoke,
}: {
  trusted: Trusted;
  onRevoke: (repoId: string | null) => void;
}) {
  const section = useRef<HTMLDivElement>(null);
  const rows = rowsOf(trusted);
  const focusAfter = (row: HTMLElement | null) => {
    const next = row?.nextElementSibling ?? row?.previousElementSibling;
    (next instanceof HTMLElement ? next : section.current)?.focus();
  };
  return (
    <div ref={section} tabIndex={-1} className="outline-none">
      {rows.length === 0 ? (
        <SettingNote>
          None yet. Verdikt asks before it first runs a repository's scripts or
          tools.
        </SettingNote>
      ) : (
        <ul
          aria-label={SCRIPT_SETTINGS["trusted-repos"].title}
          className="divide-y divide-border/60"
        >
          {rows.map((row) => (
            <li
              key={row.repoId ?? "personal"}
              tabIndex={-1}
              className="relative outline-none before:pointer-events-none before:absolute before:-inset-x-2 before:inset-y-0 before:rounded-md focus-visible:before:ring-2 focus-visible:before:ring-ring/50"
            >
              <SettingLine
                title={<span className="wrap-anywhere">{row.name}</span>}
                detail={<TrustedDetail row={row} />}
              >
                <Button
                  size="sm"
                  variant="outline"
                  aria-label={`Revoke ${row.name}`}
                  onClick={(event) => {
                    focusAfter(event.currentTarget.closest("li"));
                    onRevoke(row.repoId);
                  }}
                >
                  Revoke
                </Button>
              </SettingLine>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
