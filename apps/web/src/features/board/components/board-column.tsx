import type { BoardMember } from "@repo/sdk";

import { MemberAvatar } from "~/components/member-avatar";
import { VirtualColumnList } from "~/components/virtual-columns";
import { BoardCard } from "~/features/board/components/board-card";
import { useBoardColumn } from "~/features/board/stores/board";
import { formatCount } from "~/lib/count";

type BoardColumnProps = { member: BoardMember; scrollParent: HTMLElement };

const CARD_ESTIMATE = 60;

const CARD_GAP = 6;

export function BoardColumn({ member, scrollParent }: BoardColumnProps) {
  const ids = useBoardColumn(member.id);
  const name = member.you ? `${member.name} (you)` : member.name;
  return (
    <section aria-label={name} className="flex flex-col gap-2">
      <div className="flex h-6 items-center gap-2 px-1 text-row">
        <MemberAvatar name={member.name} size="sm" />
        <span className="min-w-0 truncate font-medium">{name}</span>
        <span className="shrink-0 text-count-muted tabular-nums">
          {formatCount(ids.length)}
        </span>
      </div>
      <VirtualColumnList
        ids={ids}
        estimate={CARD_ESTIMATE}
        gap={CARD_GAP}
        scrollParent={scrollParent}
        aria-label={`${member.name}'s tasks`}
        renderRow={(taskId) => <BoardCard taskId={taskId} mine={member.you} />}
      />
    </section>
  );
}
