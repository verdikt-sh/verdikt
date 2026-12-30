import { Link } from "@tanstack/react-router";

import { PageHeader } from "~/components/app-shell/page";
import { Button } from "~/components/ui/button";
import { type Message, type MessageCode, messageOf } from "~/lib/messages";

type LinkProblemState =
  | "used"
  | "expired"
  | "unknown"
  | "unreachable"
  | "refused";

export type LinkProblemProps = {
  state: LinkProblemState;
  kind: "invitation" | "first-admin" | "reset";
  organisation: string;
  server: string;
  reason: string | null;
  connected: boolean;
  retrying: boolean;
  onDismiss: () => void;
  onRetry: () => void;
};

type Copy = {
  title: string;
  description: string | undefined;
  retry: string | null;
  settings: boolean;
};

type ActionsProps = Pick<
  LinkProblemProps,
  "connected" | "retrying" | "onDismiss" | "onRetry"
> & { copy: Copy };

const SPENT_CODES = {
  used: {
    invitation: "ACCESS_LINK.INVITATION_USED",
    reset: "ACCESS_LINK.RESET_USED",
  },
  expired: {
    invitation: "ACCESS_LINK.INVITATION_EXPIRED",
    reset: "ACCESS_LINK.RESET_EXPIRED",
  },
} as const satisfies Record<
  "used" | "expired",
  Record<"invitation" | "reset", MessageCode>
>;

function messageFor({
  state,
  kind,
  organisation,
  server,
}: Pick<
  LinkProblemProps,
  "state" | "kind" | "organisation" | "server"
>): Message {
  const values = { organisation, server };
  switch (state) {
    case "used":
    case "expired":
      return messageOf(
        SPENT_CODES[state][kind === "reset" ? "reset" : "invitation"],
        values,
      );
    case "unknown":
      return messageOf("ACCESS_LINK.UNKNOWN", values);
    case "unreachable": {
      const stillWorks = messageOf("ACCESS_LINK.STILL_WORKS");
      return {
        ...stillWorks,
        text: messageOf("SERVER.UNREACHABLE", values).text,
        detail: stillWorks.text,
      };
    }
    case "refused":
      return messageOf("ACCESS_LINK.NOT_OPENED");
  }
}

function copyOf(
  link: Pick<
    LinkProblemProps,
    "state" | "kind" | "organisation" | "server" | "reason"
  >,
): Copy {
  const message = messageFor(link);
  return {
    title: message.text,
    description: link.reason ?? message.detail,
    retry: message.action ?? null,
    settings: link.state === "used",
  };
}

function Actions({
  copy,
  connected,
  retrying,
  onDismiss,
  onRetry,
}: ActionsProps) {
  if (copy.retry !== null) {
    return (
      <>
        <Button size="sm" disabled={retrying} onClick={onRetry}>
          {copy.retry}
        </Button>
        <Button variant="ghost" size="sm" asChild>
          <Link to="/" onClick={onDismiss}>
            Not now
          </Link>
        </Button>
      </>
    );
  }
  if (copy.settings && !connected) {
    return (
      <>
        <Button size="sm" asChild>
          <Link to="/settings/organizations" onClick={onDismiss}>
            Open Settings › Organizations
          </Link>
        </Button>
        <Button variant="ghost" size="sm" asChild>
          <Link to="/" onClick={onDismiss}>
            Continue solo
          </Link>
        </Button>
      </>
    );
  }
  return (
    <Button size="sm" asChild>
      <Link to="/" onClick={onDismiss}>
        {connected ? "Back to Verdikt" : "Continue solo"}
      </Link>
    </Button>
  );
}

export function LinkProblem({
  connected,
  retrying,
  onDismiss,
  onRetry,
  ...link
}: LinkProblemProps) {
  const copy = copyOf(link);
  return (
    <>
      <PageHeader
        scale="blocking"
        title={copy.title}
        description={copy.description}
      />
      <div className="flex items-center gap-2">
        <Actions
          copy={copy}
          connected={connected}
          retrying={retrying}
          onDismiss={onDismiss}
          onRetry={onRetry}
        />
      </div>
    </>
  );
}
