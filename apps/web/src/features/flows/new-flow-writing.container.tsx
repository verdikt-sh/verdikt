import type { FlowDetail, NewFlow } from "@repo/sdk";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { Check, CircleAlert, Ellipsis } from "lucide-react";
import { useState } from "react";

import { useDiscardNewFlow } from "~/api/flow.mutations";
import { useFlow, useNewFlow } from "~/api/flow.queries";
import { useTaskList } from "~/api/task.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { PageHeader } from "~/components/app-shell/page";
import { ConfirmDialog } from "~/components/confirm-dialog";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button, buttonVariants } from "~/components/ui/button";
import { FlowProblem } from "~/features/flows/components/flow-problem";
import { FlowsBreadcrumb } from "~/features/flows/components/flows-breadcrumb";
import { NewFlowGraph } from "~/features/flows/components/new-flow-graph";
import { useOpenFlowInEditor } from "~/features/flows/hooks/use-open-flow-in-editor";
import { useSessionStatus } from "~/hooks/use-session-statuses";
import { stepCountOf } from "~/lib/flow-node";
import { MESSAGES } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";

type Writing = { flowId: string; newFlow: NewFlow };

function useLastGoodFlow(flow: FlowDetail | null): FlowDetail | null {
  const [good, setGood] = useState<FlowDetail | null>(null);
  if (flow?.problemDetail === null && flow !== good) {
    setGood(flow);
  }
  return flow?.problemDetail === null ? flow : good;
}

function useWriting(newFlow: NewFlow): boolean {
  const tasks = useTaskList().data?.tasks ?? [];
  const session = tasks
    .find((task) => task.id === newFlow.taskId)
    ?.sessions.find((each) => each.id === newFlow.sessionId);
  const status = useSessionStatus(
    session ?? { id: "", status: "idle", markedUnread: false },
  );
  return session !== undefined && status === "working";
}

function OpenSession({ newFlow }: { newFlow: NewFlow }) {
  const { taskId, sessionId } = newFlow;
  if (taskId === null || sessionId === null) {
    return null;
  }
  return (
    <Link
      to="/tasks/$taskId/sessions/$sessionId"
      params={{ taskId, sessionId }}
      className={buttonVariants({ variant: "outline", size: "sm" })}
    >
      Open the session
    </Link>
  );
}

function DiscardButton({ flowId, token }: { flowId: string; token: string }) {
  const navigate = useNavigate();
  const discard = useDiscardNewFlow();
  const [opener, setOpener] = useState<HTMLElement | null>(null);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        disabled={discard.isPending}
        onClick={(event) => {
          setOpener(event.currentTarget);
        }}
      >
        Discard
      </Button>
      {opener !== null && (
        <ConfirmDialog
          title={`Discard ${token}?`}
          description="Its file and the scripts only it runs are deleted. The task that wrote it stays. This can't be undone."
          confirmLabel="Discard"
          focus={{ opener, moveOn: () => undefined }}
          onClose={() => {
            setOpener(null);
          }}
          onConfirm={() => {
            discard.mutateAsync({ id: flowId }).then(
              () => navigate({ to: "/flows" }),
              (error: unknown) => {
                notifyFailure(error, "FLOW.LOCAL_NOT_DISCARDED");
              },
            );
          }}
        />
      )}
    </>
  );
}

function OpenInEditor({ flowId }: { flowId: string }) {
  const editor = useOpenFlowInEditor();
  if (editor === null) {
    return null;
  }
  return (
    <Button
      variant="outline"
      size="sm"
      onClick={() => {
        editor.open(flowId);
      }}
    >
      Open in {editor.editor}
    </Button>
  );
}

function CheckLine({ flow, path }: { flow: FlowDetail | null; path: string }) {
  if (flow === null) {
    return (
      <p className="flex min-w-0 items-center gap-2 text-item">
        <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="font-medium">No flow in the file yet</span>
        <span className="truncate font-mono text-note-muted">{path}</span>
      </p>
    );
  }
  if (flow.problemDetail !== null) {
    const { place } = flow.problemDetail;
    return (
      <p className="flex min-w-0 items-center gap-2 text-item">
        <CircleAlert
          aria-hidden="true"
          className="size-3.5 shrink-0 text-destructive"
        />
        <span className="font-medium">Flow check failed</span>
        <span className="truncate text-note-muted">
          {place === null ? path : `${path} · line ${String(place.line)}`}
        </span>
      </p>
    );
  }
  return (
    <p className="flex min-w-0 items-center gap-2 text-item">
      <Check aria-hidden="true" className="size-3.5 shrink-0 text-success" />
      <span className="font-medium">Flow check passed</span>
      <span className="truncate text-note-muted">
        {stepCountOf(flow.steps.length)} · {path}, new, not pushed
      </span>
    </p>
  );
}

function StatusBar({
  writing,
  flowId,
  flow,
  shown,
  newFlow,
}: Writing & {
  writing: boolean;
  flow: FlowDetail | null;
  shown: FlowDetail | null;
}) {
  if (writing) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-2 text-item">
          <Ellipsis aria-hidden="true" className="size-3.5 shrink-0" />
          <span className="font-medium">Claude is writing the flow</span>
          <span className="truncate text-note-muted">
            {newFlow.path} · {stepCountOf(shown?.steps.length ?? 0)} so far
          </span>
        </p>
        <OpenSession newFlow={newFlow} />
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <CheckLine flow={flow} path={newFlow.path} />
      <div className="flex shrink-0 items-center gap-2">
        <OpenSession newFlow={newFlow} />
        <OpenInEditor flowId={flowId} />
        <DiscardButton flowId={flowId} token={`/${newFlow.name}`} />
      </div>
    </div>
  );
}

function Footer({ flow, writing }: { flow: FlowDetail; writing: boolean }) {
  if (writing) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="text-note-muted">
        A new file: every step is new, nothing to compare.
      </p>
      <div className="flex items-center gap-2">
        {flow.launchable && (
          <Link
            to="/new-task"
            search={{ flow: flow.id }}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            New task with this flow
          </Link>
        )}
        <Link
          to="/flows/$flowId"
          params={{ flowId: flow.id }}
          className={buttonVariants({ size: "sm" })}
        >
          Open the flow
        </Link>
      </div>
    </div>
  );
}

function NewFlowView({ flowId, newFlow }: Writing) {
  const { flow } = useFlow(flowId);
  const shown = useLastGoodFlow(flow);
  const writing = useWriting(newFlow);
  return (
    <div className="mx-auto flex w-full max-w-240 flex-col gap-4 px-6 pt-10 pb-16">
      <div className="flex flex-col gap-1">
        <div className="font-mono">
          <PageHeader scale="view" title={`/${newFlow.name}`} />
        </div>
        {newFlow.request !== null && (
          <p className="text-intro-muted">{newFlow.request}</p>
        )}
      </div>
      <StatusBar
        writing={writing}
        flowId={flowId}
        flow={flow}
        shown={shown}
        newFlow={newFlow}
      />
      <NewFlowGraph steps={shown?.steps ?? []} writing={writing} />
      <p className="text-note-muted">
        The graph follows the file: it redraws each time the file is saved.
        Click a step to read its definition. Nothing runs.
      </p>
      {!writing && flow !== null && flow.problemDetail !== null && (
        <FlowProblem problem={flow.problemDetail} />
      )}
      {flow !== null && <Footer flow={flow} writing={writing} />}
    </div>
  );
}

function NoLongerNew({ flowId }: { flowId: string }) {
  return (
    <div className="mx-auto flex w-full max-w-156 flex-col gap-3 px-6 pt-10">
      <p className="text-note-muted">
        This flow is no longer new: it was launched or discarded.
      </p>
      <Link
        to="/flows/$flowId"
        params={{ flowId }}
        className={buttonVariants({ variant: "outline", size: "sm" })}
      >
        Open the flow
      </Link>
    </div>
  );
}

export function NewFlowWritingContainer() {
  const flowId = useParams({
    from: "/_app/flows/new/$flowId",
    select: (params) => params.flowId,
  });
  const { newFlow, loading, failed } = useNewFlow(flowId);
  return (
    <main
      aria-label="New flow"
      className="flex h-full min-w-0 flex-1 flex-col overflow-y-auto bg-background"
    >
      <HeaderPortal slot="title">
        <FlowsBreadcrumb name="New flow" />
      </HeaderPortal>
      {newFlow !== null ? (
        <NewFlowView key={flowId} flowId={flowId} newFlow={newFlow} />
      ) : loading ? (
        <LoadingIndicator />
      ) : failed ? (
        <div className="px-4 py-3">
          <ErrorLine
            id="new-flow-error"
            text={MESSAGES["FLOWS.NOT_LOADED"].text}
          />
        </div>
      ) : (
        <NoLongerNew flowId={flowId} />
      )}
    </main>
  );
}
