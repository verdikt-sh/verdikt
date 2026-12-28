import type { ToolDetail } from "@repo/sdk";
import type { ToolConversation } from "@repo/sdk/task";
import { type ReactNode, useState } from "react";

import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { TrustBadge } from "~/components/script-to-trust-card";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import { Stage } from "~/components/ui/stage";
import { UploadingSpinner } from "~/components/uploading-spinner";
import { ToolFacts } from "~/features/tools/components/tool-facts";
import { ToolForm } from "~/features/tools/components/tool-form";
import { ToolProblem } from "~/features/tools/components/tool-problem";
import { ToolResult } from "~/features/tools/components/tool-result";
import { ToolScriptCard } from "~/features/tools/components/tool-script-card";
import { useToolRun } from "~/features/tools/hooks/use-tool-run";
import { useConversationAgentName } from "~/hooks/use-conversation-agent-name";
import { useConversationStatus } from "~/hooks/use-conversation-status";
import { useShownToolDetail } from "~/hooks/use-shown-tool-detail";
import { MESSAGES } from "~/lib/messages";
import { LOADS_OUTSIDE } from "~/lib/tool-approval";
import type { ListedTool } from "~/lib/tool-ref";

const VIEWS = [
  { view: "run", label: "Run" },
  { view: "script", label: "Script" },
] as const;

type View = (typeof VIEWS)[number]["view"];

function ToRead({ tool }: { tool: ToolDetail }) {
  const { holdsMore, loadsOutside } = tool.approval;
  if (
    tool.trust === "trusted" ||
    (tool.trust === "new" && !holdsMore && !loadsOutside)
  ) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2">
      <ToolScriptCard tool={tool} />
      {loadsOutside && <p className="text-note-muted">{LOADS_OUTSIDE}</p>}
    </div>
  );
}

function Tryout({
  listed,
  detail,
  conversationId,
  canRun,
}: {
  listed: ListedTool;
  detail: ToolDetail | null;
  conversationId: string | null;
  canRun: boolean;
}) {
  const { tool } = listed;
  const run = useToolRun(listed, { detail, conversationId });
  const call = run.followed?.call ?? null;
  return (
    <>
      <div className="flex flex-col gap-4">
        {tool.description !== null && (
          <p className="text-intro-muted">{tool.description}</p>
        )}
        {canRun && detail !== null && <ToRead tool={detail} />}
        <ToolForm
          listed={listed}
          detail={detail}
          run={run}
          canRun={canRun}
          shortcut={conversationId !== null}
        >
          <ToolFacts tool={tool} secrets={detail?.foundSecrets ?? []} />
        </ToolForm>
      </div>
      {run.followed !== null && call !== null && (
        <ToolResult followed={run.followed} call={call} />
      )}
      {run.failed && call === null && (
        <ErrorLine
          id="tool-run-error"
          text={MESSAGES["TOOL.RUN_NOT_READ"].text}
        />
      )}
    </>
  );
}

function Checked({
  listed,
  working,
  agentName,
}: {
  listed: ListedTool | null;
  working: boolean;
  agentName: string;
}) {
  if (working) {
    return (
      <p role="status" className="flex min-w-0 items-center gap-2">
        <UploadingSpinner className="size-3.5 text-muted-foreground" />
        <span className="truncate text-note-muted">
          {listed === null
            ? `${agentName} is writing the tool…`
            : `${agentName} is at work…`}
        </span>
      </p>
    );
  }
  return (
    <p className="truncate text-note-muted">
      {listed !== null && listed.tool.problem === null && "Checked, no problem"}
    </p>
  );
}

function ViewSwitch({
  view,
  onView,
}: {
  view: View;
  onView: (view: View) => void;
}) {
  return (
    <SegmentedControl size="label" aria-label="View" className="-ml-1">
      {VIEWS.map((each) => (
        <SegmentedControlItem
          key={each.view}
          type="button"
          size="label"
          aria-current={each.view === view ? "page" : undefined}
          onClick={() => {
            onView(each.view);
          }}
        >
          {each.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

function NotWrittenYet() {
  return (
    <Stage>
      <p className="px-6 text-center text-note-muted">
        {MESSAGES["TOOL.NOT_WRITTEN_YET"].text}
      </p>
    </Stage>
  );
}

export function ToolBeingEdited({
  listed,
  loading,
  conversation,
  script,
}: {
  listed: ListedTool | null;
  loading: boolean;
  conversation: ToolConversation | null;
  script: ReactNode;
}) {
  const [view, setView] = useState<View>("run");
  const working = useConversationStatus(conversation) === "working";
  const agentName = useConversationAgentName(conversation);
  const conversationId = conversation?.task.id ?? null;
  const detail = useShownToolDetail(listed);
  const problem = listed?.tool.problem ?? null;
  const [sound, setSound] = useState<ListedTool | null>(null);
  if (listed !== null && problem === null && sound !== listed) {
    setSound(listed);
  }

  const body = (): ReactNode => {
    if (loading) {
      return <LoadingIndicator />;
    }
    if (listed === null) {
      return <NotWrittenYet />;
    }
    return (
      <>
        <div
          hidden={view !== "run"}
          className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-4 [[hidden]]:hidden"
        >
          {problem !== null && <ToolProblem problem={problem} />}
          {sound !== null && (
            <Tryout
              listed={sound}
              detail={detail}
              conversationId={conversationId}
              canRun={problem === null}
            />
          )}
        </div>
        {view === "script" && script}
      </>
    );
  };

  return (
    <section
      aria-label="Tool"
      className="flex min-h-0 flex-1 flex-col border-t @2xl:flex-2 @2xl:min-w-72 @2xl:border-t-0 @2xl:border-l"
    >
      <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b px-4">
        <div className="flex shrink-0 items-center gap-2">
          {listed !== null && (
            <>
              <ViewSwitch view={view} onView={setView} />
              <TrustBadge trust={(detail ?? listed.tool).trust} />
            </>
          )}
        </div>
        <Checked
          listed={listed}
          working={working}
          agentName={agentName ?? "The agent"}
        />
      </div>
      {body()}
    </section>
  );
}
