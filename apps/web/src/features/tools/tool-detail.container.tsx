import type { ToolDetail, ToolSummary } from "@repo/sdk";
import { Link, useNavigate } from "@tanstack/react-router";
import { SquareArrowOutUpRight } from "lucide-react";
import { useState } from "react";

import { useToolDetail } from "~/api/tool.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { PageHeader, PageSection } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { LongText } from "~/components/long-text";
import { Button, buttonVariants } from "~/components/ui/button";
import { LastRuns } from "~/features/tools/components/last-runs";
import { NoSuchTool } from "~/features/tools/components/no-such-tool";
import { ToolBadges } from "~/features/tools/components/tool-badges";
import { ToolForm } from "~/features/tools/components/tool-form";
import { ToolMenu } from "~/features/tools/components/tool-menu";
import { ToolNotifications } from "~/features/tools/components/tool-notifications";
import { ToolProblem } from "~/features/tools/components/tool-problem";
import { ToolResult } from "~/features/tools/components/tool-result";
import { ToolTrust } from "~/features/tools/components/tool-trust";
import { ToolsBreadcrumb } from "~/features/tools/components/tools-breadcrumb";
import { useToolFile } from "~/features/tools/hooks/use-tool-file";
import { type ToolRun, useToolRun } from "~/features/tools/hooks/use-tool-run";
import { useClose } from "~/hooks/use-close";
import { useToolOnScreen } from "~/hooks/use-tool-on-screen";
import { useWritingAgent } from "~/hooks/use-writing-agent";
import { MESSAGES } from "~/lib/messages";
import { type ListedTool, toolKeyOf, toolSearchOf } from "~/lib/tool-ref";

function ToolActions({ listed }: { listed: ListedTool }) {
  const file = useToolFile(listed);
  const { agent } = useWritingAgent();
  return (
    <HeaderPortal slot="actions">
      {agent !== null && (
        <Link
          to="/flows/tools/edit/$"
          params={{ _splat: listed.tool.name }}
          search={toolSearchOf(listed)}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Edit with {agent.shortLabel}
        </Link>
      )}
      {file.editor !== null && (
        <Button
          variant="ghost-muted"
          size="sm"
          title={`Open in ${file.editor}`}
          onClick={file.open}
        >
          <span className="max-xl:sr-only">Open in {file.editor}</span>
          <SquareArrowOutUpRight aria-hidden="true" data-icon="inline-end" />
        </Button>
      )}
      <ToolMenu listed={listed} />
    </HeaderPortal>
  );
}

function Heading({ tool }: { tool: ToolSummary }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div className="min-w-0 font-mono wrap-anywhere">
          <PageHeader scale="view" title={tool.name} />
        </div>
        <ToolBadges tool={tool} />
      </div>
      {tool.description !== null && (
        <LongText className="text-intro-muted">{tool.description}</LongText>
      )}
      <p className="font-mono text-note-muted wrap-anywhere">
        {tool.file} · runs with {tool.runsWith}
      </p>
    </div>
  );
}

function RunSection({
  listed,
  detail,
  run,
  canRun,
}: {
  listed: ListedTool;
  detail: ToolDetail | null;
  run: ToolRun;
  canRun: boolean;
}) {
  const call = run.followed?.call ?? null;
  return (
    <>
      <PageSection title="Run" titleRole="heading">
        <ToolForm listed={listed} detail={detail} run={run} canRun={canRun} />
      </PageSection>
      {run.followed !== null && call !== null && (
        <ToolResult followed={run.followed} call={call} />
      )}
      {run.failed && call === null && (
        <ErrorLine
          id="tool-run-error"
          text={MESSAGES["TOOL.RUN_NOT_READ"].text}
        />
      )}
      <LastRuns listed={listed} shownId={run.callId} onPick={run.pick} />
    </>
  );
}

function ToolPage({
  listed,
  sound,
  detail,
  run,
  gone,
}: {
  listed: ListedTool;
  sound: ListedTool | null;
  detail: ToolDetail | null;
  run: ToolRun;
  gone: boolean;
}) {
  const { tool } = listed;
  return (
    <div className="mx-auto flex w-full max-w-180 flex-col gap-8 px-6 pt-10 pb-16">
      <Heading tool={tool} />
      {gone && (
        <ErrorLine id="tool-gone" text={MESSAGES["TOOL.NOT_FOUND"].text} />
      )}
      {tool.problem !== null && <ToolProblem problem={tool.problem} />}
      {!gone && tool.level === "personal" && tool.notifier && (
        <ToolNotifications tool={tool} detail={detail} />
      )}
      {detail !== null && <ToolTrust tool={detail} />}
      {(sound !== null || run.callId !== null) && (
        <RunSection
          listed={sound ?? listed}
          detail={detail}
          run={run}
          canRun={!gone && tool.problem === null}
        />
      )}
    </div>
  );
}

function ShownTool({
  listed,
  gone,
  children,
}: {
  listed: ListedTool;
  gone: boolean;
  children: React.ReactNode;
}) {
  const [sound, setSound] = useState<ListedTool | null>(null);
  if (listed.tool.problem === null && sound !== listed) setSound(listed);
  const detail = useToolDetail({
    repoId: listed.repoId,
    name: listed.tool.name,
  });
  const run = useToolRun(sound ?? listed, { detail, conversationId: null });
  const [held, setHeld] = useState(false);
  const holds = gone && (held || run.running);
  if (held !== holds) setHeld(holds);
  if (gone && !holds) return children;
  return (
    <>
      {!gone && <ToolActions listed={listed} />}
      <ToolPage
        listed={listed}
        sound={sound}
        detail={detail}
        run={run}
        gone={gone}
      />
    </>
  );
}

function keyOf({ tool, repoId }: ListedTool): string {
  return toolKeyOf({ repoId, name: tool.name });
}

function ToolAtAddress({
  listed,
  children,
}: {
  listed: ListedTool | null;
  children: React.ReactNode;
}) {
  const [opened, setOpened] = useState(listed);
  const isOpened =
    listed !== null && (opened === null || keyOf(opened) === keyOf(listed));
  if (isOpened && opened !== listed) setOpened(listed);
  if (opened === null) return children;
  return (
    <ShownTool listed={opened} gone={!isOpened}>
      {listed === null ? (
        children
      ) : (
        <ToolAtAddress key={keyOf(listed)} listed={listed}>
          {children}
        </ToolAtAddress>
      )}
    </ShownTool>
  );
}

export function ToolDetailContainer() {
  const { name, address, listed, loading, failed } = useToolOnScreen();
  const navigate = useNavigate();
  useClose(() => {
    void navigate({ to: "/flows/tools" });
  });
  return (
    <main
      aria-label="Tool"
      className="flex h-full min-w-0 flex-1 flex-col overflow-y-auto bg-background"
    >
      <HeaderPortal slot="title">
        <ToolsBreadcrumb here={name} />
      </HeaderPortal>
      <ToolAtAddress key={address} listed={listed}>
        {loading ? <LoadingIndicator /> : <NoSuchTool failed={failed} />}
      </ToolAtAddress>
    </main>
  );
}
