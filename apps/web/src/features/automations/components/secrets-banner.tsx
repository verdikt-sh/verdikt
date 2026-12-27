import type { Automation } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { TriangleAlert } from "lucide-react";
import type { ReactElement, ReactNode } from "react";

import { useFlow } from "~/api/flow.queries";
import { Banner } from "~/components/ui/banner";
import { formatNames } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

function formLink(
  automationId: string,
  fill: string | undefined,
): (label: ReactNode) => ReactElement {
  return (label) => (
    <Link
      to="/automations/$automationId/edit"
      params={{ automationId }}
      search={{ fill, turnOn: true }}
    >
      {label}
    </Link>
  );
}

export function SecretsBanner({
  automation: { id, flow },
  secrets,
}: {
  automation: Automation;
  secrets: readonly string[];
}) {
  const inputs = useFlow(flow.id).flow?.inputs ?? [];
  const { text, action: label } = messageOf(
    secrets.length === 1
      ? "AUTOMATION.SECRET_MISSING"
      : "AUTOMATION.SECRETS_MISSING",
    {
      device: THIS_DEVICE.device,
      secrets: formatNames(
        secrets.map(
          (secret) =>
            inputs.find(({ name }) => name === secret)?.label ?? secret,
        ),
      ),
    },
  );
  return (
    <Banner
      tone="warning"
      fit="wrap"
      role="status"
      icon={<TriangleAlert aria-hidden="true" className="text-warning" />}
      title={text}
      actions={[
        {
          label,
          link: formLink(id, secrets[0]),
        },
      ]}
    />
  );
}
