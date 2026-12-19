import type { FlowDetail, FlowSource } from "@repo/sdk";
import { ArrowUpRight, SquareArrowOutUpRight } from "lucide-react";

import { PageHeader } from "~/components/app-shell/page";
import { LocalDraftBadge } from "~/components/local-draft-badge";
import { Button } from "~/components/ui/button";
import { useOpenFlowInEditor } from "~/features/flows/hooks/use-open-flow-in-editor";
import { openOutside } from "~/lib/open-outside";

const SHORT_COMMIT = 7;

function EditOnGitHub({ editUrl }: { editUrl: string }) {
  return (
    <Button
      variant="outline"
      onClick={() => {
        openOutside(editUrl);
      }}
    >
      Edit on GitHub
      <ArrowUpRight aria-hidden="true" data-icon="inline-end" />
    </Button>
  );
}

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

function sourceOf(source: FlowSource): string {
  return source.kind === "base"
    ? `${source.ref} · ${source.commit.slice(0, SHORT_COMMIT)}`
    : "working tree";
}

export function FlowHeading({ flow }: { flow: FlowDetail }) {
  return (
    <div className="flex items-start gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2 font-mono">
          <PageHeader scale="view" title={flow.token} />
          {flow.draft && <LocalDraftBadge />}
        </div>
        {flow.description !== null && (
          <p className="text-intro-muted">{flow.description}</p>
        )}
        <p className="font-mono text-note-muted">
          {flow.label} · {flow.path}
        </p>
        {flow.source !== null && (
          <p className="font-mono text-note-muted">{sourceOf(flow.source)}</p>
        )}
      </div>
      {flow.editUrl === null ? (
        <OpenInEditor id={flow.id} />
      ) : (
        <EditOnGitHub editUrl={flow.editUrl} />
      )}
    </div>
  );
}
