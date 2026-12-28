import type { AgentAccount } from "@repo/sdk/agent-account";
import { Ellipsis, LogIn, Trash2 } from "lucide-react";
import { type PointerEvent, type ReactNode, type Ref, useRef } from "react";

import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { accountName, planOf } from "~/lib/agent-accounts";
import { cn } from "~/lib/cn";

type AccountRowProps = {
  account: AgentAccount;
  agent: string | null;
  icon: ReactNode;
  actionsRef: Ref<HTMLButtonElement>;
  onSignIn: () => void;
  onRemove: () => void;
};

type AccountActionsProps = {
  name: string;
  actionsRef: Ref<HTMLButtonElement>;
  onSignIn: () => void;
  onRemove: () => void;
};

const TERMINAL_NOTE = "same sign-in as your terminal";

const LOCKED =
  "Your terminal uses this sign-in too: it can't be removed from here.";

const STATES = {
  "signed-in": { label: "Signed in", dot: "bg-success" },
  "signed-out": { label: "Signed out", dot: "bg-warning" },
} as const;

export function AccountRow({
  account,
  agent,
  icon,
  actionsRef,
  onSignIn,
  onRemove,
}: AccountRowProps) {
  const name = accountName(account);
  const detail = [agent, planOf(account), account.own ? TERMINAL_NOTE : null]
    .filter((part) => part !== null)
    .join(" · ");
  return (
    <div className="flex min-h-13 flex-wrap items-center gap-x-3 gap-y-1 py-2">
      {icon}
      <div className="min-w-0 flex-[1_1_12rem]">
        <div title={name} className="truncate text-item">
          {name}
        </div>
        {detail !== "" && (
          <div className="mt-0.5 truncate text-item-detail-muted">{detail}</div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {account.state !== "unknown" && (
          <span className="flex items-center gap-2 text-item-detail-muted">
            <span
              aria-hidden="true"
              className={cn("size-1.5 rounded-full", STATES[account.state].dot)}
            />
            {STATES[account.state].label}
          </span>
        )}
        {account.state === "signed-out" && (
          <Button variant="outline" size="sm" onClick={onSignIn}>
            Sign in again
          </Button>
        )}
        {account.own ? (
          <LockedActions name={name} />
        ) : (
          <AccountActions
            name={name}
            actionsRef={actionsRef}
            onSignIn={onSignIn}
            onRemove={onRemove}
          />
        )}
      </div>
    </div>
  );
}

function LockedActions({ name }: { name: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost-locked"
          size="icon-sm"
          aria-disabled="true"
          aria-label={`Actions for ${name}: ${LOCKED}`}
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{LOCKED}</TooltipContent>
    </Tooltip>
  );
}

function AccountActions({
  name,
  actionsRef,
  onSignIn,
  onRemove,
}: AccountActionsProps) {
  const handedOff = useRef(false);
  const keepHandOff = (event: PointerEvent<HTMLDivElement>): void => {
    if (handedOff.current) {
      event.preventDefault();
    }
  };
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          ref={actionsRef}
          variant="ghost-muted"
          size="icon-sm"
          aria-label={`Actions for ${name}`}
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        size="compact"
        className="w-48"
        onCloseAutoFocus={(event) => {
          if (handedOff.current) {
            handedOff.current = false;
            event.preventDefault();
          }
        }}
      >
        <DropdownMenuItem onSelect={onSignIn}>
          <LogIn aria-hidden="true" />
          Sign in again
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => {
            handedOff.current = true;
            onRemove();
          }}
          onPointerLeave={keepHandOff}
        >
          <Trash2 aria-hidden="true" />
          Remove…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
