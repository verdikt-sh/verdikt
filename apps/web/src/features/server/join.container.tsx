import type { AccessLink, OpenedAccessLink } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { Navigate, useLocation, useNavigate } from "@tanstack/react-router";

import {
  useAcceptAccessLink,
  useDismissAccessLink,
} from "~/api/server.mutations";
import { useAccessLink, useServer } from "~/api/server.queries";
import { useSyncAnnouncement } from "~/api/sync.queries";
import { BlockingScreen } from "~/components/app-shell/blocking-screen";
import { SyncAnnouncement } from "~/components/sync-announcement";
import {
  type JoinError,
  JoinForm,
  type JoinValues,
} from "~/features/server/components/join-form";
import {
  LinkProblem,
  type LinkProblemProps,
} from "~/features/server/components/link-problem";
import { LinkTiles } from "~/features/server/components/link-tiles";
import { type MessageCode, messageOf } from "~/lib/messages";

type Problem = Pick<
  LinkProblemProps,
  "state" | "kind" | "organisation" | "server" | "reason"
>;

const EMAIL_CODES: ReadonlySet<MessageCode> = new Set([
  "SERVER.EMAIL_TAKEN",
  "SERVER.EMAIL_REQUIRED",
]);

const SOME_ORGANISATION = "your organization";

function organisationOf(link: AccessLink): string {
  return link.organisation?.name ?? SOME_ORGANISATION;
}

function joinErrorOf({
  error,
  values,
  link,
}: {
  error: unknown;
  values: JoinValues | undefined;
  link: AccessLink;
}): JoinError | null {
  if (error === null) {
    return null;
  }
  const found = exceptionCodeOf(error);
  if (found === "SERVER.ACCESS_LINK_SPENT") {
    return null;
  }
  const code: MessageCode =
    found === "SERVER.UNREACHABLE"
      ? "CONNECT.UNREACHABLE"
      : (found ?? "UNEXPECTED");
  return {
    field: EMAIL_CODES.has(code) ? "email" : "form",
    text: messageOf(code, {
      server: link.server.host,
      email: values?.email ?? link.email ?? "",
    }).text,
    offline: code === "CONNECT.UNREACHABLE",
  };
}

function spentOf(link: AccessLink | null): Problem | null {
  if (link === null || link.state === "valid") {
    return null;
  }
  return {
    state: link.state,
    kind: link.kind,
    organisation: organisationOf(link),
    server: link.server.host,
    reason: null,
  };
}

function lookFailure(error: unknown, opened: OpenedAccessLink | null): Problem {
  const code = exceptionCodeOf(error);
  const host = opened?.server.host ?? null;
  return {
    state: code === "SERVER.UNREACHABLE" ? "unreachable" : "refused",
    kind: opened?.kind ?? "invitation",
    organisation: SOME_ORGANISATION,
    server: host ?? "the server",
    reason:
      code === "SERVER.UNREACHABLE"
        ? null
        : messageOf(code ?? "UNEXPECTED", { server: host ?? "The server" })
            .text,
  };
}

function labelOf(
  link: AccessLink | null,
  opened: OpenedAccessLink | null,
): string {
  return (link ?? opened)?.kind === "reset"
    ? "Choose a new password"
    : "Join an organization";
}

function JoinAnnouncement({ organisation }: { organisation: string }) {
  const announcement = useSyncAnnouncement();
  return (
    <SyncAnnouncement
      counts={announcement.data ?? null}
      organisation={organisation}
    />
  );
}

export function JoinContainer() {
  const navigate = useNavigate();
  const accessLink = useAccessLink();
  const server = useServer();
  const accept = useAcceptAccessLink();
  const dismiss = useDismissAccessLink();
  const opened = useLocation({
    select: (location) => location.state.accessLink ?? null,
  });
  const connected = (server.data?.connection ?? null) !== null;
  const link = accessLink.data?.link ?? null;
  const valid = link?.state === "valid" ? link : null;
  const problem =
    spentOf(link) ??
    (accessLink.isError ? lookFailure(accessLink.error, opened) : null);

  if (accessLink.data !== undefined && link === null && dismiss.isIdle) {
    return <Navigate to="/" replace />;
  }

  const forget = (): void => {
    dismiss.mutate();
  };
  const retry = (): void => {
    void accessLink.refetch();
  };

  return (
    <BlockingScreen label={labelOf(link, opened)}>
      <LinkTiles organisation={valid?.organisation?.name ?? null} />
      {problem !== null && (
        <LinkProblem
          {...problem}
          connected={connected}
          retrying={accessLink.isFetching}
          onDismiss={forget}
          onRetry={retry}
        />
      )}
      {valid !== null && (
        <JoinForm
          kind={valid.kind}
          organisation={organisationOf(valid)}
          host={valid.server.host}
          invitedBy={valid.invitedBy}
          email={valid.email}
          suggestedName={accessLink.data?.suggestedName ?? null}
          pending={accept.isPending}
          announcement={
            <JoinAnnouncement organisation={organisationOf(valid)} />
          }
          error={joinErrorOf({
            error: accept.error,
            values: accept.variables,
            link: valid,
          })}
          onSubmit={(values) => {
            accept.mutate(values, {
              onSuccess: () => {
                void navigate({ to: "/" });
              },
            });
          }}
          onNotNow={forget}
        />
      )}
    </BlockingScreen>
  );
}
