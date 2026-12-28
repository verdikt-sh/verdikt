import type { CostTarget } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import type { ComponentProps } from "react";

import { useShowSpace } from "~/hooks/use-current-organisation";
import { archivedTaskLink } from "~/lib/archived-link";

type CostTargetLinkProps = Omit<ComponentProps<"a">, "href" | "target"> & {
  place: CostTarget;
};

export function CostTargetLink({ place, ...props }: CostTargetLinkProps) {
  const { taskId, orgId, runId, opens } = place;
  const showSpace = useShowSpace();
  if (opens === "archived") {
    return <Link {...archivedTaskLink(taskId)} {...props} />;
  }
  return opens === "board" ? (
    <Link
      to="/board/tasks/$taskId"
      params={{ taskId }}
      onClick={() => {
        showSpace(orgId);
      }}
      {...props}
    />
  ) : (
    <Link
      to="/tasks/$taskId"
      params={{ taskId }}
      search={runId === null ? {} : { run: runId }}
      {...props}
    />
  );
}
