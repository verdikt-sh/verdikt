import { FastForward, Hand } from "lucide-react";

import { ChoiceMenu } from "~/components/choice-menu";
import type { Choice } from "~/lib/choices";

type Transition = "goes-on" | "waits";

const TRANSITION_CHOICES: readonly Choice<Transition>[] = [
  {
    value: "goes-on",
    label: "Goes on by itself",
    description: "The next step starts when this one ends",
  },
  {
    value: "waits",
    label: "Waits for you",
    description: "You start the next step",
  },
];

type TransitionPickerProps = {
  transition: Transition;
  onChoose: ((transition: Transition) => void) | null;
};

function TransitionIcon({ transition }: { transition: Transition }) {
  return transition === "goes-on" ? (
    <FastForward aria-hidden="true" />
  ) : (
    <Hand aria-hidden="true" />
  );
}

export function TransitionPicker({
  transition,
  onChoose,
}: TransitionPickerProps) {
  if (onChoose === null) {
    return (
      <div className="ml-4 border-l border-dashed py-1.5 pl-3">
        <span className="flex items-center gap-1.5 px-2 text-note-muted [&_svg]:size-3.5">
          <TransitionIcon transition={transition} />
          {TRANSITION_CHOICES.find((choice) => choice.value === transition)
            ?.label ?? ""}
        </span>
      </div>
    );
  }
  return (
    <div className="ml-4 border-l border-dashed py-0.5 pl-3">
      <ChoiceMenu
        label="After this step"
        icon={<TransitionIcon transition={transition} />}
        choices={TRANSITION_CHOICES}
        chosen={transition}
        placeholder={TRANSITION_CHOICES[1]?.label ?? ""}
        chevron={false}
        onChoose={onChoose}
      />
    </div>
  );
}
