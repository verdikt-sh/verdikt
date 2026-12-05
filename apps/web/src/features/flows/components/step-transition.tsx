import type { FlowStep } from "@repo/sdk";
import { FastForward, Hand } from "lucide-react";

type Transition = FlowStep["transition"];

const TRANSITION_LABELS: Record<Transition, string> = {
  "goes-on": "Goes on by itself",
  waits: "Waits for you",
};

export function StepTransition({ transition }: { transition: Transition }) {
  return (
    <div className="ml-4 border-l border-dashed py-1.5 pl-3">
      <span className="flex items-center gap-1.5 px-2 text-note-muted [&_svg]:size-3.5">
        {transition === "goes-on" ? (
          <FastForward aria-hidden="true" />
        ) : (
          <Hand aria-hidden="true" />
        )}
        {TRANSITION_LABELS[transition]}
      </span>
    </div>
  );
}
