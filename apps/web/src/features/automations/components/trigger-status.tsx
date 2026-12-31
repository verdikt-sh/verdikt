import type { Automation, AutomationTrigger } from "@repo/sdk";
import { LoaderCircle, RefreshCw, TriangleAlert } from "lucide-react";

import { useIsLooking, useLookNow } from "~/api/trigger.mutations";
import { Button } from "~/components/ui/button";
import { FactLine } from "~/features/automations/components/fact-line";
import {
  failureWords,
  lastLookOf,
  lookMoment,
  looksWords,
  nextLookWords,
  whoseWords,
} from "~/features/automations/lib/trigger-words";
import { useNow } from "~/hooks/use-now";
import { shownPauseOf, stopOf } from "~/lib/automation-state";
import { capitalized } from "~/lib/capitalized";
import { formatCount } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";

type TriggerStatusProps = { automation: Automation; starts: AutomationTrigger };

function stateWords(
  automation: Automation,
  { everyMinutes }: AutomationTrigger,
): string {
  if (stopOf(automation) !== null) {
    return "Stopped";
  }
  if (!automation.enabled) {
    return "Off";
  }
  return shownPauseOf(automation) === null
    ? looksWords(everyMinutes)
    : `Paused, ${looksWords(everyMinutes).toLowerCase()}`;
}

function lookFacts({ enabled, reading }: Automation, now: Date): string[] {
  if (!enabled || reading === null) {
    return [];
  }
  const { failure, nextLookAt, queued } = reading;
  const lookedAt = lastLookOf(reading);
  const trouble = failure?.reason === "broken" ? null : failureWords(reading);
  const next =
    nextLookAt === null ? null : `next look ${nextLookWords(nextLookAt, now)}`;
  const coming = [trouble, next].filter((words) => words !== null).join(", ");
  return [
    ...(lookedAt === null ? [] : [`Last look ${lookMoment(lookedAt, now)}`]),
    ...(coming === "" ? [] : [capitalized(coming)]),
    ...(queued === 0 ? [] : [`${formatCount(queued)} queued`]),
  ];
}

function LookNow({ id, tool }: { id: string; tool: string }) {
  const look = useLookNow();
  const looking = useIsLooking(id);
  return (
    <Button
      variant="ghost-muted"
      size="sm"
      aria-busy={looking ? true : undefined}
      onClick={() => {
        if (looking) {
          return;
        }
        look.mutateAsync({ id }).catch((error: unknown) => {
          notifyFailure(error, {
            code: "TRIGGER.NOT_LOOKED",
            values: { tool },
          });
        });
      }}
    >
      {looking ? (
        <LoaderCircle
          aria-hidden="true"
          data-icon="inline-start"
          className="animate-spin motion-reduce:animate-pulse!"
        />
      ) : (
        <RefreshCw aria-hidden="true" data-icon="inline-start" />
      )}
      {looking ? "Looking…" : "Look now"}
    </Button>
  );
}

function BrokenLine({ automation, starts }: TriggerStatusProps) {
  const now = useNow();
  const failure = automation.enabled ? automation.reading?.failure : null;
  if (failure?.reason !== "broken") {
    return null;
  }
  return (
    <p className="mt-1.5 flex items-start gap-2 text-row">
      <TriangleAlert
        aria-hidden="true"
        className="mt-0.5 size-3.5 shrink-0 text-warning"
      />
      <span className="min-w-0 wrap-anywhere">
        {
          messageOf("TRIGGER.BROKEN", {
            tool: starts.tool.name,
            since: lookMoment(failure.since, now),
            problem: failure.problem ?? "Verdikt cannot read its answer.",
          }).text
        }
      </span>
    </p>
  );
}

export function TriggerStatus({ automation, starts }: TriggerStatusProps) {
  const now = useNow();
  const { id, enabled, runsHere } = automation;
  const looks = enabled && runsHere && stopOf(automation) === null;
  const facts = [
    whoseWords(starts),
    stateWords(automation, starts),
    ...lookFacts(automation, now),
  ];
  return (
    <div role="group" aria-label="What starts it" className="mt-1">
      <FactLine
        facts={[
          <span key="tool">
            When <span className="font-mono">{starts.tool.name}</span> finds
            something
          </span>,
          ...facts.map((fact) => <span key={fact}>{fact}</span>),
        ]}
        action={looks && <LookNow id={id} tool={starts.tool.name} />}
      />
      <BrokenLine automation={automation} starts={starts} />
    </div>
  );
}
