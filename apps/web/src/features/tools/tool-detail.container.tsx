import type { ToolDetail, ToolSummary } from "@repo/sdk";
import { Link, useNavigate } from "@tanstack/react-router";
import { SquareArrowOutUpRight } from "lucide-react";

import { useToolDetail } from "~/api/tool.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { PageHeader, PageSection } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { LongText } from "~/components/long-text";
import { Button } from "~/components/ui/button";
import { ToolBadges } from "~/features/tools/components/tool-badges";
import { ToolForm } from "~/features/tools/components/tool-form";
import { ToolMenu } from "~/features/tools/components/tool-menu";
import { ToolProblem } from "~/features/tools/components/tool-problem";
import { ToolScriptCard } from "~/features/tools/components/tool-script-card";
import { ToolsBreadcrumb } from "~/features/tools/components/tools-breadcrumb";
import { useToolFile } from "~/features/tools/hooks/use-tool-file";
import { useClose } from "~/hooks/use-close";
import { useToolOnScreen } from "~/hooks/use-tool-on-screen";
import { MESSAGES } from "~/lib/messages";
import type { ListedTool } from "~/lib/tool-ref";

function ToolActions({ listed }: { listed: ListedTool }) {
  const file = useToolFile(listed);
  return (
    <HeaderPortal slot="actions">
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

function ToolPage({
  tool,
  detail,
}: {
  tool: ToolSummary;
  detail: ToolDetail | null;
}) {
  return (
    <div className="mx-auto flex w-full max-w-180 flex-col gap-8 px-6 pt-10 pb-16">
      <Heading tool={tool} />
      {tool.problem !== null && <ToolProblem problem={tool.problem} />}
      {detail?.trust === "changed" && (
        <PageSection
          title="What changed"
          titleRole="heading"
          description="since you last trusted it"
        >
          <ToolScriptCard tool={detail} />
        </PageSection>
      )}
      {tool.problem === null && (
        <PageSection title="Run" titleRole="heading">
          <ToolForm tool={tool} runsIn={detail?.runsIn ?? null} />
        </PageSection>
      )}
    </div>
  );
}

function ShownTool({ listed }: { listed: ListedTool }) {
  const detail = useToolDetail({
    repoId: listed.repoId,
    name: listed.tool.name,
  });
  return (
    <>
      <ToolActions listed={listed} />
      <ToolPage tool={listed.tool} detail={detail} />
    </>
  );
}

function NoSuchTool({ failed }: { failed: boolean }) {
  return (
    <div className="flex flex-col items-start gap-2 px-4 py-3">
      <ErrorLine
        id="tool-error"
        text={MESSAGES[failed ? "TOOLS.NOT_LOADED" : "TOOL.NOT_FOUND"].text}
      />
      <Link
        to="/flows/tools"
        className="text-note-muted underline underline-offset-4 hover:text-foreground"
      >
        Back to the tools
      </Link>
    </div>
  );
}

export function ToolDetailContainer() {
  const { name, listed, loading, failed } = useToolOnScreen();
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
      {listed !== null ? (
        <ShownTool
          key={`${listed.repoId ?? ""}:${listed.tool.name}`}
          listed={listed}
        />
      ) : loading ? (
        <LoadingIndicator />
      ) : (
        <NoSuchTool failed={failed} />
      )}
    </main>
  );
}
