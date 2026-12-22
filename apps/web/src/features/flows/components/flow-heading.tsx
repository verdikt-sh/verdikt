import type { FlowDetail } from "@repo/sdk";
import { Link } from "@tanstack/react-router";
import { SquareArrowOutUpRight } from "lucide-react";

import { PageHeader } from "~/components/app-shell/page";
import { LocalCopyBadge } from "~/components/local-copy-badge";
import { Button, buttonVariants } from "~/components/ui/button";
import { useOpenFlowInEditor } from "~/features/flows/hooks/use-open-flow-in-editor";
import {
  filesCountOf,
  hasLocalCopy,
  shortSourceOf,
} from "~/lib/flow-launch-from";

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
    <div className="flex items-start gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2 font-mono">
          <PageHeader scale="view" title={flow.token} />
          <LocalCopyBadge local={flow.local} />
        </div>
        {flow.description !== null && (
          <p className="text-intro-muted">{flow.description}</p>
        )}
        <p className="font-mono text-note-muted">
          {flow.label} · {flow.path}
        </p>
        {flow.source !== null && (
          <p className="font-mono text-note-muted">
            {shortSourceOf(flow.source)}
            {hasLocalCopy(flow) && (
              <span className="font-medium text-foreground">
                {" "}
                · local changes in {filesCountOf(flow.local.files)}
              </span>
            )}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <OpenInEditor id={flow.id} />
        {flow.level === "project" && (
          <Link
            to="/flows/$flowId/edit"
            params={{ flowId: flow.id }}
            className={buttonVariants()}
          >
            Edit this flow
          </Link>
        )}
      </div>
    </div>
  );
}
