import type { NotifierTool } from "@repo/sdk/notification";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

import { useRemoveNotifierTool } from "~/api/notification.mutations";
import { useNotificationPlaces } from "~/api/notification.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { Button, buttonVariants } from "~/components/ui/button";
import { NotifierAnswering } from "~/features/settings/components/notifier-answering";
import { NotifierLastSent } from "~/features/settings/components/notifier-last-sent";
import { NotifierSecrets } from "~/features/settings/components/notifier-secrets";
import { NotifierSending } from "~/features/settings/components/notifier-sending";
import { cn } from "~/lib/cn";
import { MESSAGES } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";
import { toolSearchIn } from "~/lib/tool-ref";

function NotifierBreadcrumb({ name }: { name: string }) {
  return (
    <nav
      aria-label="Breadcrumb"
      className="mb-3 flex min-w-0 items-center gap-1 text-intro-muted"
    >
      <Link
        to="/settings/notifications"
        className="shrink-0 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        Notifications
      </Link>
      <ChevronRight aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate font-mono text-row">{name}</span>
    </nav>
  );
}

function NotifierActions({ tool: { name, found } }: { tool: NotifierTool }) {
  const navigate = useNavigate();
  const remove = useRemoveNotifierTool((error) => {
    notifyFailure(error, {
      code: "NOTIFICATION.TOOL_NOT_REMOVED",
      values: { tool: name },
    });
  });
  return (
    <div className="flex flex-wrap gap-2">
      {found !== null && (
        <Link
          to="/flows/tools/$"
          params={{ _splat: name }}
          search={toolSearchIn(null)}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
        >
          Open the tool
        </Link>
      )}
      <Button
        size="sm"
        variant="ghost-muted"
        onClick={() => {
          remove.mutate({ name });
          void navigate({ to: "/settings/notifications" });
        }}
      >
        Stop sending to it
      </Button>
    </div>
  );
}

function NotifierSettings({ tool }: { tool: NotifierTool }) {
  return (
    <>
      <NotifierSending tool={tool} />
      <NotifierAnswering tool={tool} />
      {tool.found !== null && <NotifierSecrets tool={tool.found} />}
      <NotifierLastSent name={tool.name} />
      <NotifierActions tool={tool} />
    </>
  );
}

export function NotifierToolContainer() {
  const name = useParams({
    strict: false,
    select: ({ _splat }) => _splat ?? "",
  });
  const places = useNotificationPlaces();
  if (places.data === undefined && !places.isError) return null;
  const tool = places.data?.tools.find((one) => one.name === name);
  const description = tool?.found?.description ?? null;
  return (
    <Page>
      <NotifierBreadcrumb name={name} />
      <div className="font-mono">
        <PageHeader
          title={name}
          description={
            description === null ? undefined : (
              <span className="font-sans">{description}</span>
            )
          }
        />
      </div>
      {tool === undefined ? (
        <ErrorLine
          id="notifier-tool-error"
          text={
            MESSAGES[
              places.data === undefined
                ? "NOTIFICATION.PLACES_NOT_LOADED"
                : "NOTIFIER_TOOL.NOT_FOUND"
            ].text
          }
        />
      ) : (
        <NotifierSettings key={name} tool={tool} />
      )}
    </Page>
  );
}
