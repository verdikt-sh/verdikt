import { Lock } from "lucide-react";

import { MemberAvatar } from "~/components/member-avatar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { firstNameOf } from "~/lib/member-document";

export function MemberChip({ name }: { name: string }) {
  const firstName = firstNameOf(name);
  const said = `From ${firstName}'s session · Read only`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          role="img"
          aria-label={said}
          className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border pr-1.5 pl-0.5 text-detail-muted"
        >
          <MemberAvatar name={name} size="xs" />
          <span aria-hidden="true" className="hidden @min-[430px]:inline">
            {firstName}
          </span>
          <Lock aria-hidden="true" className="size-3" />
        </span>
      </TooltipTrigger>
      <TooltipContent>{said}</TooltipContent>
    </Tooltip>
  );
}
