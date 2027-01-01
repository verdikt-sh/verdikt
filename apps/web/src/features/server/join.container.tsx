import type { AccessLink, OpenedAccessLink, ServerConnection } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { Navigate, useLocation, useNavigate } from "@tanstack/react-router";

import { useStorageChoices } from "~/api/server-storage.queries";
import {
  useAcceptAccessLink,
  useDismissAccessLink,
} from "~/api/server.mutations";
import { useAccessLink, useKnownConnections } from "~/api/server.queries";
import { BlockingScreen } from "~/components/app-shell/blocking-screen";
import { SentList } from "~/components/sent-list";
import { AlreadyConnected } from "~/features/server/components/already-connected";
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
import { useOpenOrganisation } from "~/hooks/use-current-organisation";
import { useOtherMemberRefusal } from "~/hooks/use-other-member-refusal";
import { failureCodeOf, type MessageCode, messageOf } from "~/lib/messages";

type Problem = Pick<
  LinkProblemProps,
  "state" | "kind" | "organisation" | "server" | "reason"
>;

type ValidLinkProps = {
  link: AccessLink;
  connections: readonly ServerConnection[] | null;
  suggestedName: string | null;
  onForget: () => void;
};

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
  if (exceptionCodeOf(error) === "SERVER.ACCESS_LINK_SPENT") {
    return null;
  }
  const code = failureCodeOf(error);
  return {
    field: EMAIL_CODES.has(code) ? "email" : "form",
    text: messageOf(code, {
      server: link.server.host,
      email: values?.email ?? link.email ?? "",
    }).text,
    offline: code === "CONNECT.UNREACHABLE",
  };
}

function heldByOf(
  link: AccessLink,
  connections: readonly ServerConnection[] | null,
): ServerConnection | null {
  const origin = link.server.origin;
  const same =
    origin === null || connections === null
      ? undefined
      : connections.find((connection) => connection.server.origin === origin);
  if (same === undefined) {
    return null;
  }
  if (link.kind !== "reset") {
    return same;
  }
  return link.email !== null &&
    link.email.toLowerCase() !== same.account.email.toLowerCase()
    ? same
    : null;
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

function ValidLink({
  link,
  connections,
  suggestedName,
  onForget,
}: ValidLinkProps) {
  const navigate = useNavigate();
  const accept = useAcceptAccessLink();
  const choices = useStorageChoices().data ?? null;
  const openOrganisation = useOpenOrganisation();
  const heldBy = heldByOf(link, connections);
  const refusal = useOtherMemberRefusal({
    error: accept.error,
    connections,
    wording:
      link.kind === "reset"
        ? "OTHER_MEMBER.PASSWORD_SET"
        : "OTHER_MEMBER.JOINED",
    joining: accept.variables?.email ?? link.email ?? "",
    onLeaving: onForget,
    onRemoved: () => {
      onForget();
      void navigate({ to: "/settings/organization" });
    },
  });
  const header = {
    kind: link.kind,
    organisation: organisationOf(link),
    host: link.server.host,
    invitedBy: link.invitedBy,
    email: link.email,
  };

  if (heldBy !== null) {
    return (
      <AlreadyConnected
        {...header}
        member={heldBy.account}
        onBack={() => {
          onForget();
          void navigate({ to: "/" });
        }}
        onOpenSettings={() => {
          onForget();
          openOrganisation(heldBy.orgId);
        }}
      />
    );
  }
  return (
    <>
      {refusal.dialog}
      <JoinForm
        {...header}
        suggestedName={suggestedName}
        pending={accept.isPending}
        error={
          refusal.line ??
          joinErrorOf({
            error: accept.error,
            values: accept.variables,
            link,
          })
        }
        refused={refusal.holderKnown}
        sent={
          <SentList
            organisation={organisationOf(link)}
            rules={link.sendRules}
            copiesConversations={link.copiesConversations}
            choices={choices}
            mayReturn={link.kind === "reset"}
          />
        }
        onSubmit={(values) => {
          accept.mutate(values, {
            onSuccess: () => {
              void navigate({ to: "/" });
            },
          });
        }}
        onNotNow={onForget}
      />
    </>
  );
}

export function JoinContainer() {
  const accessLink = useAccessLink();
  const dismiss = useDismissAccessLink();
  const opened = useLocation({
    select: (location) => location.state.accessLink ?? null,
  });
  const { connections, pending } = useKnownConnections();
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
          connected={connections !== null && connections.length > 0}
          retrying={accessLink.isFetching}
          onDismiss={forget}
          onRetry={retry}
        />
      )}
      {valid !== null && !pending && (
        <ValidLink
          link={valid}
          connections={connections}
          suggestedName={accessLink.data?.suggestedName ?? null}
          onForget={forget}
        />
      )}
    </BlockingScreen>
  );
}
