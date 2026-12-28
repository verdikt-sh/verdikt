import type { RepoBranch } from "@repo/sdk";

import { RepositoryMenu } from "~/features/new-task/components/repository-menu";
import { StartFromButton } from "~/features/new-task/components/start-from-button";
import { useChooseRepo } from "~/features/new-task/hooks/use-choose-repo";
import { useStartBranch } from "~/features/new-task/hooks/use-start-branch";
import { useStartLike } from "~/features/new-task/hooks/use-start-like";
import type { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import {
  useFlowFill,
  useFlowFillActions,
} from "~/features/new-task/stores/flow-fills";
import { useConnectRepo } from "~/hooks/use-connect-repo";
import { startBranchOf } from "~/lib/start-branches";

export function FormRepository({
  chosen: { home, repos, lastRepo, repo },
  flowId,
}: {
  chosen: ReturnType<typeof useTaskRepo>;
  flowId: string;
}) {
  const choose = useChooseRepo();
  const like = useStartLike(flowId);
  const fill = useFlowFill(flowId);
  const { change } = useFlowFillActions();
  const ofRepo = useStartBranch(repo);
  const start =
    ofRepo === null || like === null || like.repoId !== repo?.id
      ? ofRepo
      : {
          ...ofRepo,
          choose: (branch: RepoBranch) => {
            change(flowId, {
              ...fill,
              like: { ...like, branch: startBranchOf(branch) },
            });
          },
        };
  const addRepository = useConnectRepo(({ id }) => {
    choose(id);
  });
  if (home !== null) {
    return start === null ? null : (
      <div className="-ml-2 min-w-0">
        <StartFromButton repoName={home.name} start={start} />
      </div>
    );
  }
  return (
    <div className="-ml-2 min-w-0">
      <RepositoryMenu
        repos={repos}
        lastRepo={lastRepo}
        chosen={repo?.id ?? null}
        onChoose={choose}
        onAdd={addRepository}
        start={start}
      />
    </div>
  );
}
