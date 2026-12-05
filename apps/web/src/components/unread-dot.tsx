import { cn } from "~/lib/cn";

export function UnreadDot({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-unread-dot
      role="img"
      aria-hidden={props["aria-label"] === undefined || undefined}
      {...props}
      className={cn("size-1.5 shrink-0 rounded-full bg-brand", className)}
    />
  );
}
