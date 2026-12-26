import type { Member } from "@repo/sdk";
import { Ellipsis, KeyRound, UserMinus } from "lucide-react";
import { type PointerEvent, type Ref, useRef } from "react";

import { MemberAvatar } from "~/components/member-avatar";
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
import { ROLE_LABELS } from "~/lib/role-labels";

type MemberRowProps = {
  member: Member;
  organisation: string;
  actionsRef?: Ref<HTMLButtonElement>;
  onReset: (member: Member) => void;
  onRemove: (member: Member) => void;
};

function whyLocked({ you, role }: Member): string | null {
  if (you) {
    return "This is you. To leave on this device, disconnect below.";
  }
  return role === "owner" ? "An owner can't be changed from here." : null;
}

function LockedActions({ name, why }: { name: string; why: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost-locked"
          size="icon-sm"
          aria-disabled="true"
          aria-label={`Actions for ${name}: ${why}`}
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{why}</TooltipContent>
    </Tooltip>
  );
}

function MemberActions({
  member,
  organisation,
  actionsRef,
  onReset,
  onRemove,
}: MemberRowProps) {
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
          aria-label={`Actions for ${member.name}`}
        >
          <Ellipsis aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        size="compact"
        className="w-56"
        onCloseAutoFocus={(event) => {
          if (handedOff.current) {
            handedOff.current = false;
            event.preventDefault();
          }
        }}
      >
        <DropdownMenuItem
          onSelect={() => {
            handedOff.current = true;
            onReset(member);
          }}
          onPointerLeave={keepHandOff}
        >
          <KeyRound aria-hidden="true" />
          Reset password…
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => {
            handedOff.current = true;
            onRemove(member);
          }}
          onPointerLeave={keepHandOff}
        >
          <UserMinus aria-hidden="true" />
          Remove from {organisation}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function MemberRow(props: MemberRowProps) {
  const { member } = props;
  const why = whyLocked(member);
  return (
    <li className="flex h-13 items-center gap-3">
      <MemberAvatar name={member.name} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-item">
          {member.name}
          {member.you && (
            <span className="ml-1.5 text-muted-foreground">You</span>
          )}
        </div>
        <div className="truncate text-item-detail-muted">{member.email}</div>
      </div>
      <span className="shrink-0 text-item-detail-muted">
        {ROLE_LABELS[member.role]}
      </span>
      {why === null ? (
        <MemberActions {...props} />
      ) : (
        <LockedActions name={member.name} why={why} />
      )}
    </li>
  );
}
