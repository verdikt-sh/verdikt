import type {
  AgentAccount,
  AgentAccountOverview,
  SessionAccount,
} from "@repo/sdk/agent-account";
import { Link } from "@tanstack/react-router";
import { RotateCw } from "lucide-react";

import { useChooseSessionAccount } from "~/api/agent-account.mutations";
import { useAgentNames } from "~/api/agent.queries";
import { Banner } from "~/components/ui/banner";
import { Button } from "~/components/ui/button";
import { WarningDot } from "~/components/ui/warning-dot";
import { UploadingSpinner } from "~/components/uploading-spinner";
import { WakingBar } from "~/components/waking-bar";
import type { AccountSignIn } from "~/hooks/use-account-sign-ins";
import { useSpaceName } from "~/hooks/use-named-spaces";
import { useSignInAccount } from "~/hooks/use-sign-in-account";
import { accountById, accountName } from "~/lib/agent-accounts";
import type { Space } from "~/lib/in-space";
import { MESSAGES, messageOf } from "~/lib/messages";
import { notifySaveRefused } from "~/lib/notify";
import { SPACE_ACCOUNTS_ID } from "~/lib/settings-section";

type Choice = NonNullable<SessionAccount["choice"]>;

type AccountChoiceBarProps = {
  overview: AgentAccountOverview;
  sessionId: string;
  choice: Choice;
  replying: boolean;
};

type NotChosenBarProps = {
  agent: string;
  space: Space;
  onChoose: () => void;
};

const PREVIOUS = "the previous account";

const CHANGE_ACCOUNT = {
  label: "Change account",
  outlined: false,
  link: (label: React.ReactNode) => (
    <Link to="/settings/agents" hash={SPACE_ACCOUNTS_ID}>
      {label}
    </Link>
  ),
};

function notifyNotChosen(error: unknown): void {
  notifySaveRefused(error);
}

function failureTitle(
  { code, email }: NonNullable<AccountSignIn["failure"]>,
  account: AgentAccount,
): string {
  return code === "ACCOUNT.OTHER_SIGNED_IN"
    ? messageOf("ACCOUNT.SESSION_OTHER_SIGNED_IN", {
        other: email ?? "another account",
        email: accountName(account),
      }).text
    : MESSAGES["ACCOUNT.SESSION_SIGN_IN_FAILED"].text;
}

export function SignedOutBar({ account }: { account: AgentAccount }) {
  const { signIn, onBegin, onCancel, onCopyLink } = useSignInAccount({
    key: account.id,
    agent: account.provider,
  });
  if (signIn === null && account.state === "signed-in") {
    return <WakingBar />;
  }
  if (signIn?.failure === null) {
    return (
      <Banner
        tone="muted"
        role="status"
        edge="bottom"
        fit="wrap"
        icon={<UploadingSpinner className="size-3.5 text-muted-foreground" />}
        title={MESSAGES["ACCOUNT.SESSION_SIGNING_IN"].text}
        actions={[
          {
            label: "Copy the link",
            outlined: false,
            disabled: signIn.link === null,
            onClick: () => {
              onCopyLink(false);
            },
          },
          { label: "Cancel", outlined: true, onClick: onCancel },
        ]}
      />
    );
  }
  const failure = signIn?.failure ?? null;
  const { text, detail } = messageOf("ACCOUNT.SESSION_SIGNED_OUT", {
    email: accountName(account),
  });
  return (
    <Banner
      tone="warning"
      role="alert"
      edge="bottom"
      fit="wrap"
      icon={<WarningDot />}
      title={failure === null ? text : failureTitle(failure, account)}
      detail={detail}
      actions={[
        CHANGE_ACCOUNT,
        {
          label: failure === null ? "Sign in again" : "Try again",
          outlined: true,
          onClick: onBegin,
        },
      ]}
    />
  );
}

export function NotChosenBar({ agent, space, onChoose }: NotChosenBarProps) {
  const { text, detail } = messageOf("ACCOUNT.SESSION_NOT_CHOSEN", {
    space: useSpaceName(space),
    agent: useAgentNames()(agent),
  });
  return (
    <Banner
      tone="warning"
      role="alert"
      edge="bottom"
      fit="wrap"
      icon={<WarningDot />}
      title={text}
      detail={detail}
      actions={[{ label: "Choose an account", onClick: onChoose }]}
    />
  );
}

export function AccountChoiceBar({
  overview,
  sessionId,
  choice: { fromAccountId, toAccountId },
  replying,
}: AccountChoiceBarProps) {
  const { mutate: choose } = useChooseSessionAccount(notifyNotChosen);
  const from = accountById(overview, fromAccountId);
  const to = accountById(overview, toAccountId);
  const { text, detail } =
    MESSAGES[
      replying ? "ACCOUNT.SESSION_CHOICE_REPLYING" : "ACCOUNT.SESSION_CHOICE"
    ];
  return (
    <Banner
      tone="muted"
      role="status"
      edge="bottom"
      fit="wrap"
      icon={<WarningDot />}
      title={text}
      detail={detail}
      aside={
        <div className="flex max-w-full flex-wrap items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              choose({ sessionId, accountId: fromAccountId });
            }}
          >
            <span className="max-w-72 truncate">
              Keep {from === null ? PREVIOUS : accountName(from)}
            </span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              choose({ sessionId, accountId: toAccountId });
            }}
          >
            <RotateCw aria-hidden="true" />
            <span className="max-w-72 truncate">
              Switch to {to === null ? "the new account" : accountName(to)}
            </span>
          </Button>
        </div>
      }
    />
  );
}
