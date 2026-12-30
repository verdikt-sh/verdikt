import { useTaskList } from "~/api/task.queries";
import { LoadingIndicator } from "~/components/loading-indicator";
import { StatusCard } from "~/components/status-card";
import { Button } from "~/components/ui/button";
import { CardFooter } from "~/components/ui/card";
import { useShownSpace, useShowSpace } from "~/hooks/use-current-organisation";
import { useSpaceName } from "~/hooks/use-named-spaces";
import { inSpace, type Space } from "~/lib/in-space";

type Item = "task" | "automation" | "archived task" | "archived session";

type OtherSpacePageProps = {
  what: Item;
  space: Space;
};

export function useOtherSpacePage(
  what: Item,
  row: { orgId: Space } | null | undefined,
): React.ReactNode {
  const shown = useShownSpace();
  if (row === null || row === undefined) {
    return null;
  }
  if (shown.isPending) {
    return <LoadingIndicator />;
  }
  return inSpace(row, shown.current) ? null : (
    <OtherSpacePage what={what} space={row.orgId} />
  );
}

export function useTaskOfOtherSpace(taskId: string | null): boolean {
  const shown = useShownSpace();
  const task = useTaskList().data?.tasks.find(
    (candidate) => candidate.id === taskId,
  );
  return (
    task !== undefined && !shown.isPending && !inSpace(task, shown.current)
  );
}

export function TaskInSpace({
  taskId,
  children,
}: {
  taskId: string;
  children: React.ReactNode;
}) {
  const task = useTaskList().data?.tasks.find(
    (candidate) => candidate.id === taskId,
  );
  return useOtherSpacePage("task", task) ?? children;
}

export function OtherSpacePage({ what, space }: OtherSpacePageProps) {
  const name = useSpaceName(space);
  const showSpace = useShowSpace();
  return (
    <StatusCard
      title={`This ${what} is in ${name}`}
      description={`Switch to ${name} to open it.`}
    >
      <CardFooter>
        <Button
          onClick={() => {
            showSpace(space);
          }}
        >
          Switch to {name}
        </Button>
      </CardFooter>
    </StatusCard>
  );
}
