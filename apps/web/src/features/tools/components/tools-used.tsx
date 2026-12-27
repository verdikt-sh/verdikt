import type { ToolCall, ToolTrust } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { FileTerminal } from "lucide-react";
import type { ReactNode } from "react";

import { useTaskList } from "~/api/task.queries";
import {
  useTaskToolCalls,
  useToolQuestions,
} from "~/api/tool-question.queries";
import { useToolGroups } from "~/api/tool.queries";
import { GroupTitle } from "~/components/group-title";
import { TrustBadge } from "~/components/script-to-trust-card";
import { Button } from "~/components/ui/button";
import {
  callsText,
  type UsedTool,
  usedToolsOf,
} from "~/features/tools/lib/used-tools";
import { formatCount } from "~/lib/format";
import { type ListedTool, listedToolsOf, toolSearchOf } from "~/lib/tool-ref";

const SHOWN = 60;

const NO_CALLS: readonly ToolCall[] = [];

function UsedToolRow({
  used,
  listed,
  trust,
}: {
  used: UsedTool;
  listed: ListedTool | null;
  trust: ToolTrust | null;
}) {
  const row: ReactNode = (
    <>
      <FileTerminal
        aria-hidden="true"
        className="size-4 shrink-0 text-muted-foreground"
      />
      <span className="flex min-w-0 flex-1 items-center gap-2">
        <span className="min-w-0 truncate font-mono">{used.name}</span>
        {trust !== null && <TrustBadge trust={trust} />}
      </span>
      <span className="shrink-0 text-detail-muted tabular-nums">
        {callsText(used.calls)}
      </span>
    </>
  );
  return listed === null ? (
    <div className="flex h-8 items-center gap-2 px-2 text-item">{row}</div>
  ) : (
    <Button asChild variant="file-row" size="file-row">
      <Link
        to="/flows/tools/$"
        params={{ _splat: used.name }}
        search={toolSearchOf(listed)}
      >
        {row}
      </Link>
    </Button>
  );
}

export function ToolsUsed({ taskId }: { taskId: string }) {
  const used = usedToolsOf(useTaskToolCalls(taskId) ?? NO_CALLS);
  const { groups } = useToolGroups();
  const repoName =
    useTaskList().data?.tasks.find(({ id }) => id === taskId)?.repoName ?? null;
  const questions = useToolQuestions();
  if (used.length === 0) return null;

  const listed = groups === null ? [] : listedToolsOf(groups);
  const listedOf = ({ name, level }: UsedTool): ListedTool | null =>
    listed.find(
      (one) =>
        one.tool.name === name &&
        one.tool.repoName === (level === "personal" ? null : repoName),
    ) ?? null;
  const askedTrustOf = ({ name, level }: UsedTool): ToolTrust | null => {
    for (const question of questions) {
      if (
        question.taskId === taskId &&
        question.name === name &&
        question.level === level &&
        question.ask.kind === "trust"
      ) {
        return question.ask.trust;
      }
    }
    return null;
  };
  return (
    <section aria-label="Tools used">
      <GroupTitle title="Tools used" count={used.length} />
      <ul>
        {used.slice(0, SHOWN).map((tool) => {
          const found = listedOf(tool);
          return (
            <li key={`${tool.level}:${tool.name}`}>
              <UsedToolRow
                used={tool}
                listed={found}
                trust={askedTrustOf(tool) ?? found?.tool.trust ?? null}
              />
            </li>
          );
        })}
      </ul>
      {used.length > SHOWN && (
        <p className="px-2 pt-2 text-note-muted">
          {formatCount(used.length - SHOWN)} more.
        </p>
      )}
    </section>
  );
}
