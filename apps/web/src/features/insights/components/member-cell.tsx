import { MemberAvatar } from "~/components/member-avatar";
import { cn } from "~/lib/cn";

const FORMER_MEMBER = "Former member";

function memberLabel(name: string | null): string {
  return name ?? FORMER_MEMBER;
}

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
