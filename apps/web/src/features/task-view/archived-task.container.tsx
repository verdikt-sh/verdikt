import type { ArchivedTaskView } from "@repo/sdk/archive";
import { useParams } from "@tanstack/react-router";
import { Archive } from "lucide-react";
import { useState } from "react";

import { useConversationPlaces } from "~/api/archive.queries";
import { useRunOfTask } from "~/api/automation.queries";
import { useRunsOfTask } from "~/api/flow.queries";
import { ArchivedHeader } from "~/components/app-shell/archived-header";
import {
  taskItemOf,
  WithArchivedTask,
} from "~/components/app-shell/archived-page-state";
import { Page, PageHeader, PageSection } from "~/components/app-shell/page";
import { ArchivedTitleDetails } from "~/components/app-shell/title-details";
import { LoadingIndicator } from "~/components/loading-indicator";
import { ArchivedDocuments } from "~/features/task-view/components/archived-documents";
import { ArchivedSessions } from "~/features/task-view/components/archived-sessions";
import { ArchivedRun } from "~/features/task-view/components/run-of-archived-task";
import { TaskMeta } from "~/features/task-view/components/task-meta";
import { useOrganisationName } from "~/hooks/use-organisation-name";
import { formatCount } from "~/lib/format";
import { messageText } from "~/lib/message-text";
import { type MessageCode, MESSAGES } from "~/lib/messages";
import { standaloneSessions } from "~/lib/run-sessions";
import { THIS_DEVICE } from "~/lib/secret-place";

const FILES: Record<ArchivedTaskView["files"], MessageCode> = {
  gone: "ARCHIVED.FILES_GONE",
  here: "ARCHIVED.FILES_HERE",
  checkout: "ARCHIVED.FILES_IN_CHECKOUT",
};

function RunsAndSessions({ task }: { task: ArchivedTaskView }) {
  const { runs, failed } = useRunsOfTask(task.id);
  const conversations = {
    places: useConversationPlaces(task),
    organisation: useOrganisationName(task.orgId),
  };
  if (runs === null) {
    return failed ? (
      <>
        <p className="text-row-muted">
          {MESSAGES["ARCHIVED.RUNS_NOT_LOADED"].text}
        </p>
        <ArchivedSessions
          taskId={task.id}
          sessions={task.sessions}
          conversations={conversations}
        />
      </>
    ) : (
      <LoadingIndicator />
    );
  }
  return (
    <>
      {runs.length > 0 && (
        <PageSection
          title="Runs"
          titleRole="heading"
          description={
            <span className="text-count-muted">{formatCount(runs.length)}</span>
          }
        >
          <div className="flex flex-col gap-3">
            {runs.toReversed().map((run, index) => (
              <ArchivedRun
                key={run.runId}
                taskId={task.id}
                run={run}
                conversations={conversations}
                openAtFirst={index === 0}
              />
            ))}
          </div>
        </PageSection>
      )}
      <ArchivedSessions
        taskId={task.id}
        sessions={standaloneSessions(task.sessions, runs)}
        conversations={conversations}
      />
    </>
  );
}

function ArchivedTaskPage({ task }: { task: ArchivedTaskView }) {
  const run = useRunOfTask(task.id);
  const [scroll, setScroll] = useState<HTMLElement | null>(null);
  return (
    <main
      ref={setScroll}
      aria-label="Archived task"
      data-scroll-restoration-id={`archived-task:${task.id}`}
      className="min-h-0 flex-1 overflow-y-auto"
    >
      <ArchivedHeader item={taskItemOf(task)} title={task.title} />
      <Page width="wide">
        <PageHeader title={task.title} scale="view" />
        <TaskMeta
          repoName={task.repoName}
          branch={task.branch}
          startedBy={
            run
              ? {
                  id: run.automationRemoved ? null : run.automationId,
                  name: run.automationName,
                }
              : null
          }
        >
          <span className="flex items-center gap-1.5">
            <Archive aria-hidden="true" className="size-3.5 shrink-0" />
            {messageText(FILES[task.files], { device: THIS_DEVICE.device })}
          </span>
        </TaskMeta>
        <ArchivedTitleDetails task={task} />
        <div className="mt-7 flex flex-col gap-8">
          <RunsAndSessions task={task} />
          <ArchivedDocuments task={task} scrollParent={scroll} />
        </div>
      </Page>
    </main>
  );
}

export function ArchivedTaskContainer() {
  const { archivedTaskId } = useParams({
    from: "/_app/archived/tasks/$archivedTaskId/",
  });
  return (
    <WithArchivedTask taskId={archivedTaskId}>
      {(task) => <ArchivedTaskPage key={task.id} task={task} />}
    </WithArchivedTask>
  );
}
