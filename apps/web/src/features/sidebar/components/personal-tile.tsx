import { HardDrive } from "lucide-react";

export function PersonalTile() {
  return (
    <span
      aria-hidden="true"
      className="flex size-5 shrink-0 items-center justify-center rounded-sm bg-foreground/8"
    >
      <HardDrive className="size-3 text-muted-foreground" />
    </span>
  );
}
