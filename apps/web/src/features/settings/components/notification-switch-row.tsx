import type { LucideIcon } from "lucide-react";
import { useId } from "react";

import { Switch } from "~/components/ui/switch";
import { cn } from "~/lib/cn";

type NotificationSwitchRowProps = {
  title: string;
  description: string;
  icon?: { glyph: LucideIcon; className: string };
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
};

export function NotificationSwitchRow({
  title,
  description,
  icon,
  checked,
  onCheckedChange,
}: NotificationSwitchRowProps) {
  const titleId = useId();
  const descriptionId = useId();
  const Glyph = icon?.glyph;
  return (
    <div className="flex min-h-12 items-center gap-3 px-4 py-2.5">
      {Glyph !== undefined && (
        <Glyph
          aria-hidden="true"
          className={cn("size-4 shrink-0", icon?.className)}
        />
      )}
      <div className="min-w-0 flex-1">
        <div id={titleId} className="text-item-title">
          {title}
        </div>
        <div id={descriptionId} className="mt-0.5 text-item-detail-muted">
          {description}
        </div>
      </div>
      <Switch
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        checked={checked}
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
}
