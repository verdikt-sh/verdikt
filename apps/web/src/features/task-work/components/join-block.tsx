import type { LaneMerge, RunMerge } from "@repo/sdk";

import { Badge } from "~/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { InlineCode } from "~/components/ui/inline-code";
import { agentLabelOf } from "~/lib/agent-label";
import { MERGE_ALL_PARTS } from "~/lib/flow-step";
import {
  formatCount,
  formatCounted,
  formatNames,
  type Noun,
} from "~/lib/format";
import { heldOnAgent, LANE_OUTCOMES, mergeFailureText } from "~/lib/lanes";
import { filesToChoose, keptVersions } from "~/lib/merge-choice";

type StepState = "done" | "active" | "next";

interface JoinStep {
  kind: "check" | "merge" | "agent" | "choice" | "next";
  title: string;
  detail: string;
}

const CONFLICT: Noun = { one: "conflict", other: "conflicts" };

const HUNK: Noun = { one: "hunk", other: "hunks" };

function checkedOf({
  lane,
  outcome,
  paths,
  hunks,
  unmarked,
}: LaneMerge): string {
  const chosen = new Set(unmarked.flatMap(({ names }) => names));
  const texts = paths.filter((path) => !chosen.has(path)).length;
  const conflicts =
    unmarked.length === 0 ? hunks : Math.max(hunks, texts) + unmarked.length;
  if (outcome === "left-out") {
    return `${lane} ${LANE_OUTCOMES["left-out"]}`;
  }
  if (outcome === "merged" && conflicts === 0) {
    return `${lane} clean`;
  }
  return `${lane}: ${formatCounted(conflicts, CONFLICT)} in ${paths.join(", ")}`;
}

function agentStepOf(merge: RunMerge, name: string): JoinStep | null {
  const agent = merge.agent;
  const from = `${agentLabelOf(merge.resolve)}, from resolve:`;
  if (agent !== null && !agent.review) {
    return {
      kind: "agent",
      title: `${name} resolves ${agent.paths.join(", ")}`,
      detail: `${from} · ${formatCounted(agent.hunks, HUNK)}`,
    };
  }
  return agent !== null || merge.resolve.always
    ? {
        kind: "agent",
        title: `${name} reviews the merge`,
        detail: `${from} always`,
      }
    : null;
}

function choiceStepOf({ lanes }: RunMerge): JoinStep | null {
  const files = filesToChoose(lanes);
  return files.length === 0
    ? null
    : {
        kind: "choice",
        title: `You choose a version of ${formatNames(files)}`,
        detail: keptVersions(lanes).join(" · "),
      };
}

function resolvingStepsOf(merge: RunMerge, name: string): JoinStep[] {
  const agent = agentStepOf(merge, name);
  const choice = choiceStepOf(merge);
  const resolves = merge.agent !== null && !merge.agent.review;
  return (resolves ? [agent, choice] : [choice, agent]).filter(
    (step) => step !== null,
  );
}

function stepsOf(merge: RunMerge, name: string): JoinStep[] {
  const merged = merge.lanes
    .filter(({ outcome }) => outcome === "merged")
    .map(({ lane }) => lane);
  const steps: JoinStep[] = [
    {
      kind: "check",
      title: "Checked with git merge-tree",
      detail: merge.lanes.map(checkedOf).join(" · "),
    },
    {
      kind: "merge",
      title:
        merged.length === 0
          ? "Nothing merged into the task"
          : `${formatNames(merged)} merged into the task`,
      detail: "no agent: nothing rewritten, costs nothing",
    },
    ...resolvingStepsOf(merge, name),
  ];
  return merge.next === null
    ? steps
    : [
        ...steps,
        {
          kind: "next",
          title: `Then ${merge.next.id} runs`,
          detail:
            merge.next.does === merge.next.id
              ? "the flow's next step"
              : `${merge.next.does}, the flow's next step`,
        },
      ];
}

function heldAt(failure: RunMerge["failure"]): JoinStep["kind"] {
  if (heldOnAgent(failure)) return "agent";
  return failure === "choice" ? "choice" : "check";
}

function activeOf(merge: RunMerge, steps: readonly JoinStep[]): number {
  const placeOf = (kind: JoinStep["kind"]): number =>
    Math.max(
      0,
      steps.findIndex((step) => step.kind === kind),
    );
  switch (merge.phase) {
    case "checking":
      return 0;
    case "merging":
      return 1;
    case "resolving":
      return placeOf("agent");
    case "held":
      return placeOf(heldAt(merge.failure));
    case "done":
      return merge.next === null ? steps.length : steps.length - 1;
  }
}

function stateOf(index: number, active: number): StepState {
  if (index < active) {
    return "done";
  }
  return index === active ? "active" : "next";
}

export function JoinBlock({
  merge,
  agentName = "An agent",
}: {
  merge: RunMerge;
  agentName?: string | undefined;
}) {
  const steps = stepsOf(merge, agentName);
  const active = activeOf(merge, steps);
  return (
    <Card className="mx-4 my-3">
      <CardHeader>
        <CardTitle>{MERGE_ALL_PARTS}</CardTitle>
        <CardDescription>
          Each part did a different piece of the work, so all of them stay. An
          A/B is the other case: a pick keeps one lane (
          <InlineCode>merge: winner</InlineCode>).
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="flex flex-col gap-3">
          {steps.map((step, index) => {
            const state = stateOf(index, active);
            return (
              <li key={step.title} data-state={state} className="flex gap-3">
                <Badge variant="step" data-state={state}>
                  {formatCount(index + 1)}
                </Badge>
                <span className="flex flex-col">
                  <span className="font-medium">{step.title}</span>
                  <span className="text-muted-foreground">{step.detail}</span>
                </span>
              </li>
            );
          })}
        </ol>
        {merge.failure === null || heldAt(merge.failure) !== "check" ? null : (
          <p className="mt-3 text-muted-foreground">
            {mergeFailureText(merge.failure)}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
