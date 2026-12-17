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
import { ROLE_LABELS } from "~/lib/role-labels";

type MemberRowProps = {
  member: Member;
  organisation: string;
  actionsRef?: Ref<HTMLButtonElement>;
  onReset: (member: Member) => void;
  onRemove: (member: Member) => void;
};

export function MemberRow({
  member,
  organisation,
  actionsRef,
  onReset,
  onRemove,
}: MemberRowProps) {
  const actionable = !member.you && member.role !== "owner";
  const handedOff = useRef(false);
  const keepHandOff = (event: PointerEvent<HTMLDivElement>): void => {
    if (handedOff.current) {
      event.preventDefault();
    }
  };
  return (
    <li className="flex h-13 items-center gap-3 px-4">
      <MemberAvatar name={member.name} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-item-title">
          {member.name}
          {member.you && (
            <span className="ml-1.5 font-normal text-muted-foreground">
              You
            </span>
          )}
        </div>
        <div className="truncate text-note-muted">{member.email}</div>
      </div>
      <span className="w-16 shrink-0 text-item-detail-muted">
        {ROLE_LABELS[member.role]}
      </span>
      <span className="flex w-7 shrink-0 justify-end">
        {actionable && (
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
        )}
      </span>
    </li>
  );
}
