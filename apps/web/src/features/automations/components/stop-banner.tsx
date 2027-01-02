import type {
  Automation,
  AutomationDetail,
  AutomationTrigger,
  TriggerStop,
} from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import { type ReactElement, type ReactNode, useState } from "react";

import { useResumeTrigger } from "~/api/trigger.mutations";
import { Banner, type BannerAction } from "~/components/ui/banner";
import { BurstDialog } from "~/features/automations/components/burst-dialog";
import { TriggerToolTrust } from "~/features/automations/components/trigger-tool-trust";
import { formatCount } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";

type StopBannerProps = {
  detail: AutomationDetail;
  starts: AutomationTrigger;
  stop: TriggerStop;
};

const CODES = {
  "key-refused": "STOP.KEY_REFUSED",
  "secret-missing": "STOP.SECRET_MISSING",
  "tool-missing": "STOP.TOOL_MISSING",
  "tool-changed": "STOP.TOOL_CHANGED",
  "tool-untrusted": "STOP.TOOL_UNTRUSTED",
  burst: "STOP.BURST",
  "too-many-runs": "STOP.TOO_MANY_RUNS",
} as const satisfies Record<TriggerStop["reason"], string>;

function toolOf({ repo }: Automation, { tool }: AutomationTrigger) {
  return { ...tool, repoId: tool.level === "personal" ? null : repo.id };
}

function secretsLink(words: ReactNode): ReactElement {
  return <Link to="/settings/secrets">{words}</Link>;
}

function editLink(automationId: string): (words: ReactNode) => ReactElement {
  return (words) => (
    <Link to="/automations/$automationId/edit" params={{ automationId }}>
      {words}
    </Link>
  );
}

function useResume({ id, name }: Automation): BannerAction {
  const resume = useResumeTrigger();
  return {
    label: "Resume",
    busy: resume.isPending,
    onClick: () => {
      resume.mutate(
        { id },
        {
          onError: (error) => {
            notifyFailure(error, {
              code: "STOP.NOT_RESUMED",
              values: { name },
            });
          },
        },
      );
    },
  };
}

export function StopBanner({ detail, starts, stop }: StopBannerProps) {
  const { automation, askedEvents } = detail;
  const { id, reading } = automation;
  const [asks, setAsks] = useState(false);
  const resume = useResume(automation);
  const { reason, problem, since } = stop;
  const tool = starts.tool.name;
  const asked = reading?.asked ?? askedEvents.length;
  const { text, action: label } = messageOf(CODES[reason], {
    tool,
    count: formatCount(asked),
    problem: problem ?? `${tool} lacks a secret.`,
  });
  const actionsOf = (): BannerAction[] => {
    switch (reason) {
      case "key-refused":
      case "secret-missing":
        return [{ label, link: secretsLink }, resume];
      case "tool-missing":
        return [{ label, link: editLink(id) }, resume];
      case "tool-changed":
      case "tool-untrusted":
      case "burst":
        return [
          {
            label,
            onClick: () => {
              setAsks(true);
            },
          },
        ];
      case "too-many-runs":
        return [resume];
    }
  };
  return (
    <>
      <Banner
        tone="warning"
        fit="wrap"
        role="status"
        icon={<TriangleAlert aria-hidden="true" className="text-warning" />}
        title={text}
        actions={actionsOf()}
      />
      {reason === "burst" ? (
        asks && (
          <BurstDialog
            automationId={id}
            burstAt={since}
            events={askedEvents}
            asked={asked}
            onClose={() => {
              setAsks(false);
            }}
          />
        )
      ) : (
        <TriggerToolTrust
          tool={toolOf(automation, starts)}
          open={asks}
          onOpenChange={setAsks}
        />
      )}
    </>
  );
}
