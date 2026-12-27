import type { FlowStep } from "@repo/sdk";
import { Link } from "@tanstack/react-router";

import { Badge } from "~/components/ui/badge";
import { useToolsOfFlow } from "~/features/flows/hooks/use-tools-of-flow";
import { formatCounted } from "~/lib/format";
import { type ListedTool, toolSearchOf } from "~/lib/tool-ref";

const TOOL = { one: "tool", other: "tools" };

type StepOfFlow = { flowId: string; step: FlowStep };

function toolLinkOf(listed: ListedTool) {
  return {
    to: "/flows/tools/$",
    params: { _splat: listed.tool.name },
    search: toolSearchOf(listed),
  } as const;
}

export function StepWith({
  step,
}: {
  step: Pick<FlowStep, "with" | "arguments">;
}) {
  const given = Object.entries(step.with ?? {});
  const rows =
    step.arguments === null || step.arguments.length === 0
      ? given
      : [...given, ["arguments", step.arguments.join("\n")] as const];
  return rows.length === 0 ? null : (
    <dl
      aria-label="Values"
      className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-0.5 pr-3 pb-2.5 pl-10 font-mono text-note-muted"
    >
      {rows.map(([name, value]) => (
        <div key={name} className="contents">
          <dt>{name}</dt>
          <dd className="whitespace-pre-wrap wrap-anywhere text-foreground">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function StepToolLink({ flowId, step }: StepOfFlow) {
  const listed = useToolsOfFlow(flowId).find(
    ({ tool }) => tool.name === step.skill,
  );
  return listed === undefined ? (
    <span className="truncate font-mono text-note-muted">{step.skill}</span>
  ) : (
    <Link
      {...toolLinkOf(listed)}
      className="truncate font-mono text-note-muted hover:text-foreground hover:underline"
    >
      {step.skill}
    </Link>
  );
}

function NamedTool({
  name,
  known,
  inProblem,
}: {
  name: string;
  known: readonly ListedTool[];
  inProblem: boolean;
}) {
  const inside = known.filter(({ tool }) => tool.name.startsWith(`${name}/`));
  const listed = known.find(({ tool }) => tool.name === name);
  if (inside.length > 0) {
    return (
      <Badge variant="outline" asChild>
        <Link to="/flows/tools">
          <span className="font-mono">{name}/</span>
          <span className="text-muted-foreground">
            {formatCounted(inside.length, TOOL)}
          </span>
        </Link>
      </Badge>
    );
  }
  if (listed !== undefined) {
    return (
      <Badge variant="outline" asChild>
        <Link {...toolLinkOf(listed)}>
          <span className="font-mono">{name}</span>
        </Link>
      </Badge>
    );
  }
  return inProblem && known.length > 0 ? (
    <Badge variant="outline">
      <span className="text-destructive">
        <span className="font-mono">{name}</span> does not exist
      </span>
    </Badge>
  ) : (
    <Badge variant="outline">
      <span className="font-mono">{name}</span>
    </Badge>
  );
}

export function CanUse({ flowId, step }: StepOfFlow) {
  const known = useToolsOfFlow(flowId);
  return (
    <div className="flex flex-wrap items-center gap-1.5 pr-3 pb-2.5 pl-10">
      <span className="mr-1 text-note-muted">Can use</span>
      {step.tools.map((name) => (
        <NamedTool
          key={name}
          name={name}
          known={known}
          inProblem={step.problem !== null}
        />
      ))}
    </div>
  );
}
