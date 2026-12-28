import type { FlowDetail } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { SquareArrowOutUpRight } from "lucide-react";

import { PageHeader } from "~/components/app-shell/page";
import { FlowVersionBadge } from "~/components/flow-version-badge";
import { LongText } from "~/components/long-text";
import { Button, buttonVariants } from "~/components/ui/button";
import { useOpenFlowInEditor } from "~/features/flows/hooks/use-open-flow-in-editor";
import { useWritingAgent } from "~/hooks/use-writing-agent";
import { versionNameOf } from "~/lib/flow-launch-from";

function OpenInEditor({ id }: { id: string }) {
  const editor = useOpenFlowInEditor();
  if (editor === null) {
    return null;
  }
  return (
    <Button
      variant="outline"
      onClick={() => {
        editor.open(id);
      }}
    >
      Open in {editor.editor}
      <SquareArrowOutUpRight aria-hidden="true" data-icon="inline-end" />
    </Button>
  );
}

export function FlowHeading({
  flow,
  readOnly,
}: {
  flow: FlowDetail;
  readOnly: boolean;
}) {
  const { agent } = useWritingAgent();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 font-mono">
          <PageHeader scale="view" title={flow.token} />
          <FlowVersionBadge flow={flow} />
        </div>
        {!readOnly && (
          <div className="flex shrink-0 items-center gap-2">
            <OpenInEditor id={flow.id} />
            {agent !== null && (
              <Link
                to="/flows/$flowId/edit"
                params={{ flowId: flow.id }}
                className={buttonVariants()}
              >
                Edit with {agent.shortLabel}
              </Link>
            )}
          </div>
        )}
      </div>
      {flow.description !== null && (
        <LongText className="text-intro-muted">{flow.description}</LongText>
      )}
      <p className="font-mono text-note-muted">
        {flow.label} · {flow.path}
        {readOnly && ` · ${versionNameOf(flow)}`}
        {flow.onCheckout && " · runs in your checkout"}
      </p>
    </div>
  );
}
