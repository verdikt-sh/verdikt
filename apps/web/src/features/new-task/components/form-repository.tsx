import { RepositoryMenu } from "~/features/new-task/components/repository-menu";
import { StartFromButton } from "~/features/new-task/components/start-from-button";
import { useChooseRepo } from "~/features/new-task/hooks/use-choose-repo";
import { useStartBranch } from "~/features/new-task/hooks/use-start-branch";
import type { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import { useConnectRepo } from "~/hooks/use-connect-repo";

export function FormRepository({
  chosen: { home, repos, lastRepo, repo },
}: {
  chosen: ReturnType<typeof useTaskRepo>;
}) {
  const choose = useChooseRepo();
  const start = useStartBranch(repo);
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
