import type { Automation, AutomationTrigger } from "@repo/sdk";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { Fragment } from "react";

import { useIsLooking, useLookNow } from "~/api/trigger.mutations";
import { Button } from "~/components/ui/button";
import {
  lookMoment,
  looksWords,
  nextLookWords,
  whoseWords,
} from "~/features/automations/lib/trigger-words";
import { useNow } from "~/hooks/use-now";
import { shownPauseOf, stopOf } from "~/lib/automation-state";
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
  const { lookedAt, nextLookAt, queued } = reading;
  return [
    ...(lookedAt === null ? [] : [`Last look ${lookMoment(lookedAt, now)}`]),
    ...(nextLookAt === null
      ? []
      : [`Next look ${nextLookWords(nextLookAt, now)}`]),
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
    <p className="mt-1 text-note-muted wrap-anywhere">
      {
        messageOf("TRIGGER.BROKEN", {
          tool: starts.tool.name,
          since: lookMoment(failure.since, now),
          problem: failure.problem ?? "Verdikt cannot read its answer.",
        }).text
      }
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
      <div className="flex min-h-7 flex-wrap items-center gap-x-2 gap-y-1 text-row-muted">
        <span>
          When <span className="font-mono">{starts.tool.name}</span> finds
          something
        </span>
        {facts.map((fact) => (
          <Fragment key={fact}>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{fact}</span>
          </Fragment>
        ))}
        {looks && <LookNow id={id} tool={starts.tool.name} />}
      </div>
      <BrokenLine automation={automation} starts={starts} />
    </div>
  );
}
