import type { FlowStep } from "@repo/sdk";
import { FastForward, Hand } from "lucide-react";

import { TRANSITIONS } from "~/lib/flow-step";

type Transition = FlowStep["transition"];

export function StepTransition({ transition }: { transition: Transition }) {
  return (
    <div className="ml-4 border-l border-dashed py-1.5 pl-3">
      <span className="flex items-center gap-1.5 px-2 text-note-muted [&_svg]:size-3.5">
        {transition === "goes-on" ? (
          <FastForward aria-hidden="true" />
        ) : (
          <Hand aria-hidden="true" />
        )}
        {TRANSITIONS[transition]}
      </span>
    </div>
  );
}
