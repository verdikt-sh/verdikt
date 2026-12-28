import type { Agent } from "@repo/sdk";

import { AgentIcon } from "~/components/agent-icon";
import { cn } from "~/lib/cn";

type AgentMarkProps = {
  mark: Pick<Agent, "icon" | "label" | "shortLabel"> | null;
  name: "shown" | "wide-only" | "hidden";
  className?: string;
};

const NAME_CLASS: Record<AgentMarkProps["name"], string> = {
  shown: "",
  "wide-only": "max-lg:sr-only",
  hidden: "sr-only",
};

export function AgentMark({ mark, name, className }: AgentMarkProps) {
  return mark === null ? null : (
    <span
      title={mark.label}
      className={cn("flex shrink-0 items-center gap-1", className)}
    >
      <AgentIcon path={mark.icon} className="size-3.5" />
      <span className={NAME_CLASS[name]}>{mark.shortLabel}</span>
    </span>
  );
}
