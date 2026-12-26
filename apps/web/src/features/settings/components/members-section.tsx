import type { Member } from "@repo/sdk";
import { UserPlus } from "lucide-react";
import { useRef } from "react";

import type { ConfirmFocus } from "~/components/confirm-dialog";
import { Button } from "~/components/ui/button";
import { ListState } from "~/features/settings/components/list-state";
import { MemberRow } from "~/features/settings/components/member-row";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { useFocusAfterRead } from "~/features/settings/hooks/use-focus-after-read";
import { useNeighbourFocus } from "~/features/settings/hooks/use-neighbour-focus";
import { MESSAGES } from "~/lib/messages";
import { formatCount } from "~/lib/number-format";

type MembersSectionProps = {
  members: Member[] | undefined;
  failed: boolean;
  retrying: boolean;
  listedAt: number;
  organisation: string;
  onRetry: () => void;
  onInvite: (opener: HTMLElement) => void;
  onReset: (member: Member, opener: HTMLElement | null) => void;
  onRemove: (member: Member, focus: ConfirmFocus) => void;
};

export function MembersSection({
  members,
  failed,
  retrying,
  listedAt,
  organisation,
  onRetry,
  onInvite,
  onReset,
  onRemove,
}: MembersSectionProps) {
  const focus = useNeighbourFocus(members ?? []);
  const invite = useRef<HTMLButtonElement>(null);
  const followFocus = useFocusAfterRead(listedAt, [invite]);
  return (
    <SettingGroup
      title="Members"
      note={
        members === undefined ? undefined : (
          <span className="tabular-nums">{formatCount(members.length)}</span>
        )
      }
      action={
        <Button
          ref={invite}
          variant="outline"
          size="sm"
          onClick={(event) => {
            onInvite(event.currentTarget);
          }}
        >
          <UserPlus aria-hidden="true" />
          Invite
        </Button>
      }
    >
      {members === undefined ? (
        <ListState
          text={
            MESSAGES[failed ? "MEMBERS.NOT_LOADED" : "MEMBERS.LOADING"].text
          }
          failed={failed}
          retrying={retrying}
          onRetry={() => {
            followFocus();
            onRetry();
          }}
        />
      ) : (
        <ul className="divide-y divide-border/60">
          {members.map((member) => (
            <MemberRow
              key={member.id}
              member={member}
              organisation={organisation}
              actionsRef={focus.keep(member)}
              onReset={(chosen) => {
                onReset(chosen, focus.buttonOf(chosen));
              }}
              onRemove={(chosen) => {
                onRemove(chosen, {
                  opener: focus.buttonOf(chosen),
                  moveOn: () => {
                    focus.moveOn(chosen, invite.current);
                  },
                });
              }}
            />
          ))}
        </ul>
      )}
    </SettingGroup>
  );
}
