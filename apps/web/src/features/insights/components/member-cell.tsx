import { MemberAvatar } from "~/components/member-avatar";
import { memberLabel } from "~/features/insights/lib/member-label";
import { cn } from "~/lib/cn";

export function MemberCell({ name }: { name: string | null }) {
  const label = memberLabel(name);
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="flex shrink-0 @max-sm:hidden">
        <MemberAvatar name={label} size="sm" />
      </span>
      <span
        title={label}
        className={cn(
          "line-clamp-1 break-all whitespace-normal",
          name === null && "text-muted-foreground",
        )}
      >
        {label}
      </span>
    </span>
  );
}
