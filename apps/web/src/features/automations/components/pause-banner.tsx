import type { Automation, AutomationPause } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import type { ComponentProps, ReactElement, ReactNode } from "react";

import { Banner } from "~/components/ui/banner";
import { LAUNCH_TEXT } from "~/features/automations/stores/automation-drafts";
import { useConnectRepo } from "~/hooks/use-connect-repo";
import { pauseWords } from "~/lib/automation-state";

type PauseBannerProps = { automation: Automation; pause: AutomationPause };

type Action = NonNullable<ComponentProps<typeof Banner>["actions"]>[number];

function linkOf({
  automation: { id, flow },
  pause,
}: PauseBannerProps): (label: ReactNode) => ReactElement {
  const flowId = flow.id;
  if (pause.reason === "flow-broken" && flowId !== null) {
    return (label) => (
      <Link to="/flows/$flowId" params={{ flowId }}>
        {label}
      </Link>
    );
  }
  return (label) => (
    <Link
      to="/automations/$automationId/edit"
      params={{ automationId: id }}
      search={{
        fill:
          pause.reason === "launch-text-missing"
            ? LAUNCH_TEXT
            : pause.inputs[0]?.name,
      }}
    >
      {label}
    </Link>
  );
}

export function PauseBanner({ automation, pause }: PauseBannerProps) {
  const connect = useConnectRepo();
  const { text, action: label } = pauseWords({ ...automation, pause });
  const actionOf = (): Action => {
    if (pause.reason === "repo-missing") {
      return { label, onClick: connect };
    }
    return { label, link: linkOf({ automation, pause }) };
  };
  return (
    <Banner
      tone="warning"
      fit="wrap"
      role="status"
      icon={<TriangleAlert aria-hidden="true" className="text-warning" />}
      title={text}
      actions={[actionOf()]}
    />
  );
}
