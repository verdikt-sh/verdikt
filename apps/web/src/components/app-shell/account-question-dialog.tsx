import type { AgentAccountOverview } from "@repo/sdk/agent-account";
import { Plus } from "lucide-react";
import { useId, useRef, useState } from "react";

import { useAccountAgentName } from "~/api/agent.queries";
import { AccountSignInRow } from "~/components/account-sign-in-row";
import { ConfirmDialog } from "~/components/confirm-dialog";
import { Button } from "~/components/ui/button";
import {
  RadioGroup,
  RadioGroupItem,
  RadioGroupMark,
} from "~/components/ui/radio-group";
import { NEW_ACCOUNT } from "~/hooks/use-account-sign-ins";
import { useSignInAccount } from "~/hooks/use-sign-in-account";
import { accountName, listedAccounts, planOf } from "~/lib/agent-accounts";

type AccountQuestionDialogProps = {
  overview: AgentAccountOverview;
  space: string;
  confirmLabel: string;
  opener: HTMLElement | null;
  onClose: () => void;
  onCancel: () => void;
  onConfirm: (accountId: string) => void;
};

export function AccountQuestionDialog({
  overview,
  space,
  confirmLabel,
  opener,
  onClose,
  onCancel,
  onConfirm,
}: AccountQuestionDialogProps) {
  const [picked, setPicked] = useState<string | null>(null);
  const first = useRef<HTMLButtonElement>(null);
  const id = useId();
  const agentName = useAccountAgentName();
  const { signIn: adding, ...addition } = useSignInAccount(
    NEW_ACCOUNT,
    setPicked,
  );
  const accounts = listedAccounts(overview);
  const ready = accounts.some((account) => account.id === picked);
  const close = (): void => {
    if (adding !== null) {
      addition.onCancel();
    }
    onClose();
  };
  return (
    <ConfirmDialog
      title={`Which ${agentName} account for ${space}?`}
      description={`Every session in ${space} starts with it. You can change it in Settings.`}
      confirmLabel={confirmLabel}
      variant="default"
      ready={ready}
      initialFocus={first}
      focus={{ opener, moveOn: () => opener?.focus() }}
      onClose={close}
      onCancel={() => {
        close();
        onCancel();
      }}
      onConfirm={() => {
        if (picked !== null) {
          onConfirm(picked);
        }
      }}
    >
      <RadioGroup
        layout="list"
        aria-label={`${agentName} account`}
        value={picked ?? ""}
        onValueChange={setPicked}
      >
        {accounts.map((account, index) => (
          <RadioGroupItem
            key={account.id}
            ref={index === 0 ? first : undefined}
            variant="row"
            value={account.id}
            aria-labelledby={`${id}-${account.id}`}
            aria-describedby={`${id}-${account.id}-detail`}
          >
            <RadioGroupMark />
            <span
              id={`${id}-${account.id}`}
              className="min-w-0 flex-1 truncate"
            >
              {accountName(account)}
            </span>
            <span
              id={`${id}-${account.id}-detail`}
              className="shrink-0 text-item-detail-muted"
            >
              {account.state === "signed-out" ? "Signed out" : planOf(account)}
            </span>
          </RadioGroupItem>
        ))}
      </RadioGroup>
      {adding === null ? (
        <div className="-mx-2 mt-0.5">
          <Button
            variant="ghost-muted"
            size="step-row"
            onClick={addition.onBegin}
          >
            <Plus aria-hidden="true" className="size-3.5" />
            Add another account
          </Button>
        </div>
      ) : (
        <AccountSignInRow title="New account" signIn={adding} {...addition} />
      )}
    </ConfirmDialog>
  );
}
