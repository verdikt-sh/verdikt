import { MemberAvatar } from "~/components/member-avatar";

export function CreatorAvatar({
  name,
  size,
  className = "",
}: {
  name: string;
  size: "sm" | "xs";
  className?: string;
}) {
  const label = `Created by ${name}`;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`shrink-0 ${className}`}
    >
      <MemberAvatar name={name} size={size} />
    </span>
  );
}
