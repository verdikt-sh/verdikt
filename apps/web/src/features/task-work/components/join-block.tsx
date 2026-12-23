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
import { MERGE_ALL_PARTS } from "~/lib/flow-entries";
import { formatCount, formatCounted, type Noun } from "~/lib/format";
import { heldOnAgent, LANE_OUTCOMES, mergeFailureText } from "~/lib/lanes";

type StepState = "done" | "active" | "next";

interface JoinStep {
  title: string;
  detail: string;
}

const CONFLICT: Noun = { one: "conflict", other: "conflicts" };

const HUNK: Noun = { one: "hunk", other: "hunks" };

function checkedOf({ lane, outcome, paths, hunks }: LaneMerge): string {
  if (outcome === "left-out") {
    return `${lane} ${LANE_OUTCOMES["left-out"]}`;
  }
  if (outcome === "merged" && hunks === 0) {
    return `${lane} clean`;
  }
  return `${lane}: ${formatCounted(hunks, CONFLICT)} in ${paths.join(", ")}`;
}

function namesOf(lanes: readonly string[]): string {
  if (lanes.length < 2) {
    return lanes.join("");
  }
  return `${lanes.slice(0, -1).join(", ")} and ${lanes.at(-1) ?? ""}`;
}

function agentStepOf(merge: RunMerge): JoinStep | null {
  const agent = merge.agent;
  const from = `${agentLabelOf(merge.resolve)}, from resolve:`;
  if (agent !== null && !agent.review) {
    return {
      title: `An agent resolves ${agent.paths.join(", ")}`,
      detail: `${from} · ${formatCounted(agent.hunks, HUNK)}`,
    };
  }
  return agent !== null || merge.resolve.always
    ? { title: "An agent reviews the merge", detail: `${from} always` }
    : null;
}

function stepsOf(merge: RunMerge): JoinStep[] {
  const merged = merge.lanes
    .filter(({ outcome }) => outcome === "merged")
    .map(({ lane }) => lane);
  const agent = agentStepOf(merge);
  const steps = [
    {
      title: "Checked with git merge-tree",
      detail: merge.lanes.map(checkedOf).join(" · "),
    },
    {
      title:
        merged.length === 0
          ? "Nothing merged into the task"
          : `${namesOf(merged)} merged into the task`,
      detail: "no agent: nothing rewritten, costs nothing",
    },
    ...(agent === null ? [] : [agent]),
  ];
  return merge.next === null
    ? steps
    : [
        ...steps,
        {
          title: `Then ${merge.next.id} runs`,
          detail:
            merge.next.does === merge.next.id
              ? "the flow's next step"
              : `${merge.next.does}, the flow's next step`,
        },
      ];
}

function activeOf(merge: RunMerge, steps: readonly JoinStep[]): number {
  const agentAt = 2;
  switch (merge.phase) {
    case "checking":
      return 0;
    case "merging":
      return 1;
    case "resolving":
      return agentAt;
    case "held":
      return heldOnAgent(merge.failure) ? agentAt : 0;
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

export function JoinBlock({ merge }: { merge: RunMerge }) {
  const steps = stepsOf(merge);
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
        {merge.failure === null || heldOnAgent(merge.failure) ? null : (
          <p className="mt-3 text-muted-foreground">
            {mergeFailureText(merge.failure)}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
