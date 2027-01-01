import type { BoardMember } from "@repo/sdk";

import { MemberAvatar } from "~/components/member-avatar";
import { VirtualColumnList } from "~/components/virtual-columns";
import { BoardCard } from "~/features/board/components/board-card";
import type { Warming } from "~/features/board/hooks/use-warm-on-point";
import { showsActivity } from "~/features/board/lib/card-activity";
import { readBoardCard, useBoardColumn } from "~/features/board/stores/board";
import { formatCount } from "~/lib/count";

type BoardColumnProps = {
  member: BoardMember;
  scrollParent: HTMLElement;
  warming: Warming;
  offline: boolean;
};

const CARD_HEIGHT = 60;

const ACTIVITY_HEIGHT = 29;

const CARD_GAP = 6;

function estimateCard(taskId: string): number {
  const activity = readBoardCard(taskId)?.activity ?? null;
  return showsActivity(activity) ? CARD_HEIGHT + ACTIVITY_HEIGHT : CARD_HEIGHT;
}

export function BoardColumn({
  member,
  scrollParent,
  warming,
  offline,
}: BoardColumnProps) {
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
        estimate={estimateCard}
        gap={CARD_GAP}
        scrollParent={scrollParent}
        aria-label={`${member.name}'s tasks`}
        renderRow={(taskId) => (
          <BoardCard
            taskId={taskId}
            mine={member.you}
            warming={warming}
            offline={offline}
          />
        )}
      />
    </section>
  );
}
