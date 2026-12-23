import type { FlowSummary } from "@repo/sdk";
import { useState } from "react";

import { useFlowGroups } from "~/api/flow.queries";
import { useChooseRepo } from "~/features/new-task/hooks/use-choose-repo";
import { useTaskRepo } from "~/features/new-task/hooks/use-task-repo";
import { type FlowsFrom, flowsFromOf, offeredFrom } from "~/lib/flows-from";
import { readFlowsFrom, writeFlowsFrom } from "~/lib/flows-from-storage";

type FlowsFromRead = {
  from: FlowsFrom;
  chosen: ReturnType<typeof useTaskRepo>;
  organisation: string | null;
  flows: FlowSummary[];
  loading: boolean;
  failed: boolean;
  choose: (from: FlowsFrom) => void;
  chooseRepo: (repoId: string) => void;
};

export function useFlowsFrom(pick: string): FlowsFromRead {
  const chosen = useTaskRepo(pick);
  const { groups, failed } = useFlowGroups();
  const chooseTaskRepo = useChooseRepo();
  const [from, setFrom] = useState(() => flowsFromOf(pick) ?? readFlowsFrom());
  const choose = (next: FlowsFrom): void => {
    setFrom(next);
    writeFlowsFrom(next);
  };
  const shared = groups?.find(({ kind }) => kind === "organisation") ?? null;
  const read =
    from === "repository"
      ? chosen.flows
      : {
          flows: (groups ?? []).flatMap((group) => group.flows),
          loading: groups === null && !failed,
          failed,
        };
  return {
    from,
    chosen,
    organisation: shared?.label ?? null,
    flows: offeredFrom(read.flows, from),
    loading: read.loading || chosen.repos.data === undefined,
    failed: read.failed,
    choose,
    chooseRepo: (repoId) => {
      choose("repository");
      chooseTaskRepo(repoId);
    },
  };
}
