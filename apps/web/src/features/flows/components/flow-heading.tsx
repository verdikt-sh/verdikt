import type { FlowDetail } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { SquareArrowOutUpRight } from "lucide-react";

import { PageHeader } from "~/components/app-shell/page";
import { Button, buttonVariants } from "~/components/ui/button";
import { FlowStateBadge } from "~/features/flows/components/flow-state-badge";
import { LongText } from "~/features/flows/components/long-text";
import { useOpenFlowInEditor } from "~/features/flows/hooks/use-open-flow-in-editor";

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

export function FlowHeading({ flow }: { flow: FlowDetail }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-2 font-mono">
          <PageHeader scale="view" title={flow.token} />
          <FlowStateBadge flow={flow} />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <OpenInEditor id={flow.id} />
          {flow.level !== "organisation" && (
            <Link
              to="/flows/$flowId/edit"
              params={{ flowId: flow.id }}
              className={buttonVariants()}
            >
              Edit with Claude
            </Link>
          )}
        </div>
      </div>
      {flow.description !== null && (
        <LongText className="text-intro-muted">{flow.description}</LongText>
      )}
      <p className="font-mono text-note-muted">
        {flow.label} · {flow.path}
      </p>
    </div>
  );
}
