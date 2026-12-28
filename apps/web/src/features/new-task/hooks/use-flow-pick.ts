import type { FlowDetail, FlowSummary, LaunchFrom } from "@repo/sdk";
import { useState } from "react";

import { usePreloadedFlows } from "~/api/flow.queries";
import { useProposedAgent } from "~/features/new-task/hooks/use-agent-choice";
import { useFlowStart } from "~/features/new-task/hooks/use-flow-start";
import { useFlowsFrom } from "~/features/new-task/hooks/use-flows-from";
import { useHeldPress } from "~/features/new-task/hooks/use-held-press";
import {
  type LaunchedFlow,
  useLaunchedFlow,
} from "~/features/new-task/hooks/use-launched-flow";
import { NO_FILL } from "~/features/new-task/stores/flow-fills";
import { launchFromOf, launchProblemOf } from "~/lib/flow-launch-from";
import { filteredFlows } from "~/lib/flows-from";
import { launchesFromList } from "~/lib/launch-ask";
import { NO_FLOW, NO_FLOW_NAME } from "~/lib/new-task-search";
import { AT_DEFAULT, type StartAsk, startAskOf } from "~/lib/start-ask";
import type { NewTask } from "~/lib/task-cache";

export type OpenedFlow = { id: string; from: LaunchFrom; repo: string };

export type LaunchedPick = OpenedFlow & { agents: readonly string[] };

type Picking = {
  pick: string;
  from: LaunchFrom;
  starting: boolean;
  onOpen: (opened: OpenedFlow) => void;
  onLaunch: (start: NewTask, launched: LaunchedPick) => void;
  focusLaunch: () => void;
};

type Chosen = { id: string | null; from: LaunchFrom };

export type FlowPick = {
  read: ReturnType<typeof useFlowsFrom>;
  typed: string;
  type: (text: string) => void;
  flows: FlowSummary[];
  rows: string[];
  picked: string | null;
  choose: (row: string) => void;
  move: (by: number) => void;
  repo: string;
  open: () => void;
  remember: () => void;
  launch: () => void;
};

export type PreviewedFlow = {
  summary: FlowSummary;
  detail: LaunchedFlow;
  from: LaunchFrom;
  onFrom: (from: LaunchFrom) => void;
};

function rowsOf(flows: readonly FlowSummary[], typed: string): string[] {
  const offersNoFlow = NO_FLOW_NAME.toLowerCase().includes(
    typed.trim().toLowerCase(),
  );
  return [...(offersNoFlow ? [NO_FLOW] : []), ...flows.map(({ id }) => id)];
}

function pickedOf(
  rows: readonly string[],
  { wanted, loading }: { wanted: string; loading: boolean },
): string | null {
  if (rows.includes(wanted)) {
    return wanted;
  }
  return loading
    ? null
    : (rows.find((row) => row !== NO_FLOW) ?? rows[0] ?? null);
}

function isBlocked(flow: FlowDetail | null, from: LaunchFrom): boolean {
  return flow !== null && launchProblemOf(flow, from) !== null;
}

function usePreviewed(
  summary: FlowSummary | null,
  { start, asked }: { start: StartAsk; asked: Chosen },
): {
  detail: LaunchedFlow;
  from: LaunchFrom;
  onFrom: (from: LaunchFrom) => void;
} {
  const id = summary?.id ?? null;
  const [chosen, setChosen] = useState<Chosen>(asked);
  const own = chosen.id === id ? chosen.from : "base";
  const from = summary === null ? "base" : launchFromOf(summary, own);
  return {
    detail: useLaunchedFlow(id, { from, start }),
    from,
    onFrom: (next) => {
      setChosen({ id, from: next });
    },
  };
}

export function useFlowPick({
  pick,
  from: asked,
  starting,
  onOpen,
  onLaunch,
  focusLaunch,
}: Picking): {
  agents: readonly string[];
  list: FlowPick;
  previewed: PreviewedFlow | null;
} {
  const read = useFlowsFrom(pick);
  const startAt =
    read.from === "repository" ? startAskOf(read.chosen.repo) : AT_DEFAULT;
  usePreloadedFlows(read.flows, startAt.startRef);
  const [typed, setTyped] = useState("");
  const [wanted, setWanted] = useState(pick);
  const flows = filteredFlows(read.flows, typed);
  const rows = rowsOf(flows, typed);
  const picked = pickedOf(rows, { wanted, loading: read.loading });
  const summary = flows.find(({ id }) => id === picked) ?? null;
  const { detail, from, onFrom } = usePreviewed(summary, {
    start: startAt,
    asked: { id: pick, from: asked },
  });
  const { agentsOf, startOf, loading } = useFlowStart(summary?.id ?? "");
  const repo = read.chosen.repo?.id ?? "";
  const ownAgent = useProposedAgent();
  const blocked = isBlocked(detail.flow, from);

  const remember = (): void => {
    read.choose(read.from);
  };

  const known = detail.flow ?? summary;
  const ready = known !== null && launchesFromList(known);

  const openForm = (): void => {
    if (picked !== null && !blocked) {
      remember();
      onOpen({ id: picked, from, repo });
    }
  };

  const launch = (): void => {
    const { flow } = detail;
    const start =
      flow !== null && ready && !blocked
        ? startOf(flow, { from, fill: NO_FILL })
        : null;
    if (start === null || flow === null) {
      openForm();
    } else if (!starting) {
      remember();
      onLaunch(start, { id: flow.id, from, repo, agents: agentsOf(flow) });
    }
  };

  const { press: pressLaunch } = useHeldPress(
    { on: picked, loading: detail.loading || loading },
    launch,
  );

  return {
    agents: summary === null ? [ownAgent] : agentsOf(detail.flow),
    list: {
      read,
      typed,
      type: (text) => {
        setTyped(text);
        if (text.trim() !== "") {
          setWanted(filteredFlows(read.flows, text)[0]?.id ?? "");
        }
      },
      flows,
      rows,
      picked,
      choose: setWanted,
      move: (by) => {
        const at = picked === null ? -1 : rows.indexOf(picked);
        const next = rows[Math.min(Math.max(at + by, 0), rows.length - 1)];
        if (next !== undefined) {
          setWanted(next);
        }
      },
      repo,
      open: ready ? focusLaunch : openForm,
      remember,
      launch: ready ? pressLaunch : openForm,
    },
    previewed: summary === null ? null : { summary, detail, from, onFrom },
  };
}
