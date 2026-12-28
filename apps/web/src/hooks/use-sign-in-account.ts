import type { AgentAccountOverview } from "@repo/sdk/agent-account";

import {
  type SignInPlace,
  useAccountSignInRun,
} from "~/api/account-sign-in.mutations";
import { useEnterAccountCode } from "~/api/agent-account.mutations";
import {
  type AccountSignIn,
  newAccountKeyOf,
  useAccountSignIn,
} from "~/hooks/use-account-sign-ins";
import { writeClipboard } from "~/lib/clipboard";
import { notify, notifyFailure } from "~/lib/notify";
import { openOutside } from "~/lib/open-outside";

export type AccountSignInControl = {
  signIn: AccountSignIn | null;
  onBegin: () => void;
  onCancel: () => void;
  onCopyLink: (withCode: boolean) => void;
  onCode: (code: string) => void;
};

export function useSignInAccount(
  place: SignInPlace,
  onSignedIn?: (accountId: string) => void,
): AccountSignInControl {
  const { key } = place;
  const signIn = useAccountSignIn(key);
  const run = useAccountSignInRun();
  const { mutate: enterCode } = useEnterAccountCode();
  return {
    signIn,
    onBegin: () => {
      run.begin(place, {
        onLink: openOutside,
        ...(onSignedIn === undefined ? {} : { onSignedIn }),
      });
    },
    onCancel: () => {
      run.cancel(key);
    },
    onCopyLink: (withCode) => {
      const link = signIn?.link ?? null;
      if (link === null) {
        return;
      }
      const text = withCode ? (link.manualUrl ?? link.url) : link.url;
      void writeClipboard({ text, html: null }).then((copied) => {
        notify(copied ? "ACCOUNT.LINK_COPIED" : "DOC_LINK.NOT_COPIED");
      });
    },
    onCode: (code) => {
      const accountId = signIn?.accountId ?? null;
      if (accountId !== null) {
        enterCode(
          { accountId, code },
          {
            onError: (error) => {
              notifyFailure(error, "UNEXPECTED");
            },
          },
        );
      }
    },
  };
}

export function useResumeSignIns(): (overview: AgentAccountOverview) => void {
  const { resume } = useAccountSignInRun();
  return ({ accounts, adding }) => {
    for (const { id, provider, signingIn } of accounts) {
      if (signingIn) {
        resume({ key: id, agent: provider }, id);
      }
    }
    for (const { accountId, provider } of adding) {
      resume({ key: newAccountKeyOf(provider), agent: provider }, accountId);
    }
  };
}
