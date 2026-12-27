import type { SpaceChangeFacts } from "@repo/sdk/agent-account";
import { Workflow } from "lucide-react";
import { useId, useState } from "react";

import { ConfirmDialog } from "~/components/confirm-dialog";
import { DialogPoints } from "~/components/dialog-points";
import {
  RadioGroup,
  RadioGroupItem,
  RadioGroupMark,
} from "~/components/ui/radio-group";
import { formatCount } from "~/lib/number-format";

export type RunningChoice = "keep" | "restart" | "each";

type ChangeAccountDialogProps = {
  space: string;
  account: string;
  facts: SpaceChangeFacts;
  opener: HTMLElement | null;
  onClose: () => void;
  onConfirm: (running: RunningChoice) => void;
};

type Choice = { value: RunningChoice; title: string; detail: string };

const OF_ONE: Choice[] = [
  {
    value: "keep",
    title: "Keep it running",
    detail: "It switches at its next start.",
  },
  {
    value: "restart",
    title: "Restart it now",
    detail: "It resumes its conversation.",
  },
  {
    value: "each",
    title: "Decide in the session",
    detail: "It asks when you open it.",
  },
];

const OF_SEVERAL: Choice[] = [
  {
    value: "keep",
    title: "Keep them running",
    detail: "They switch at their next start.",
  },
  {
    value: "restart",
    title: "Restart them now",
    detail: "They resume their conversation.",
  },
  {
    value: "each",
    title: "Decide in each session",
    detail: "Each one asks when you open it.",
  },
];

function interruptedText(interrupted: number): string {
  return interrupted === 1
    ? "1 reply is interrupted."
    : `${formatCount(interrupted)} replies are interrupted.`;
}

function choicesOf(asked: number, interrupted: number): Choice[] {
  return (asked === 1 ? OF_ONE : OF_SEVERAL).map((choice) =>
    choice.value === "restart" && interrupted > 0
      ? {
          ...choice,
          detail: `${choice.detail} ${interruptedText(interrupted)}`,
        }
      : choice,
  );
}

function inFlowsText(inFlowRuns: number): string {
  return inFlowRuns === 1
    ? "1 session in a flow switches at its next start."
    : `${formatCount(inFlowRuns)} sessions in a flow switch at their next start.`;
}

export function ChangeAccountDialog({
  space,
  account,
  facts: { running, interrupted, inFlowRuns },
  opener,
  onClose,
  onConfirm,
}: ChangeAccountDialogProps) {
  const [picked, setPicked] = useState<RunningChoice>("keep");
  const id = useId();
  const asked = running - inFlowRuns;
  const choices = choicesOf(asked, interrupted);
  const sessions =
    asked === 1
      ? "1 session is running"
      : `${formatCount(asked)} sessions are running`;
  return (
    <ConfirmDialog
      title={`Use ${account} in ${space}?`}
      description={`${sessions} on the previous account.`}
      confirmLabel="Change"
      variant="default"
      focus={{ opener, moveOn: () => opener?.focus() }}
      onClose={onClose}
      onConfirm={() => {
        onConfirm(picked);
      }}
    >
      <RadioGroup
        aria-label="Running sessions"
        layout="list"
        value={picked}
        onValueChange={(value) => {
          const choice = choices.find((one) => one.value === value);
          if (choice !== undefined) {
            setPicked(choice.value);
          }
        }}
      >
        {choices.map(({ value, title, detail }) => (
          <RadioGroupItem
            key={value}
            variant="row"
            value={value}
            aria-labelledby={`${id}-${value}`}
            aria-describedby={`${id}-${value}-detail`}
          >
            <RadioGroupMark />
            <span className="min-w-0 flex-1">
              <span id={`${id}-${value}`} className="block">
                {title}
              </span>
              <span
                id={`${id}-${value}-detail`}
                className="block text-item-detail-muted"
              >
                {detail}
              </span>
            </span>
          </RadioGroupItem>
        ))}
      </RadioGroup>
      {inFlowRuns > 0 && (
        <div className="mt-3">
          <DialogPoints
            points={[{ icon: Workflow, text: inFlowsText(inFlowRuns) }]}
          />
        </div>
      )}
    </ConfirmDialog>
  );
}
