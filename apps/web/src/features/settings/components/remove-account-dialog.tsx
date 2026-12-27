import { CircleUser, Power, Workflow } from "lucide-react";

import { ConfirmDialog, type ConfirmFocus } from "~/components/confirm-dialog";
import { type DialogPoint, DialogPoints } from "~/components/dialog-points";
import { MESSAGES } from "~/lib/messages";
import { formatCount } from "~/lib/number-format";

type RemovalFacts = {
  spaces: readonly string[];
  onlyLeft: string | null;
  running: number;
  stepRuns: boolean;
};

type RemoveAccountDialogProps = {
  name: string;
  facts: RemovalFacts;
  focus: ConfirmFocus;
  onClose: () => void;
  onConfirm: () => void;
};

const AND = new Intl.ListFormat("en", { type: "conjunction" });

function pointsOf({
  spaces,
  onlyLeft,
  running,
  stepRuns,
}: RemovalFacts): DialogPoint[] {
  if (stepRuns) {
    const { text } = MESSAGES["AGENT_ACCOUNT.PLAYS_FLOW_STEP"];
    return [{ icon: Workflow, text }];
  }
  const points: DialogPoint[] = [];
  if (spaces.length > 0) {
    const uses = spaces.length === 1 ? "uses" : "use";
    const next =
      onlyLeft === null
        ? "Verdikt asks for another account at the next start."
        : `The next sessions start with ${onlyLeft}.`;
    points.push({
      icon: CircleUser,
      text: `${AND.format(spaces)} ${uses} it. ${next}`,
    });
  }
  if (running > 0) {
    points.push({
      icon: Power,
      text:
        running === 1
          ? "1 running session turns off."
          : `${formatCount(running)} running sessions turn off.`,
    });
  }
  return points;
}

export function RemoveAccountDialog({
  name,
  facts,
  focus,
  onClose,
  onConfirm,
}: RemoveAccountDialogProps) {
  const points = pointsOf(facts);
  return (
    <ConfirmDialog
      title={`Remove ${name}?`}
      description="Its sign-in is deleted from this device. The account itself, your settings and your conversations stay."
      confirmLabel="Remove"
      ready={!facts.stepRuns}
      focus={focus}
      onClose={onClose}
      onConfirm={onConfirm}
    >
      {points.length > 0 && <DialogPoints points={points} />}
    </ConfirmDialog>
  );
}
