import type { LucideIcon } from "lucide-react";
import { useId, useRef } from "react";

import { Switch } from "~/components/ui/switch";
import { useFoundSetting } from "~/features/settings/hooks/use-found-setting";
import type { Setting } from "~/features/settings/lib/setting";
import { cn } from "~/lib/cn";

type SwitchRowProps = {
  setting: Setting;
  description: string;
  icon?: { glyph: LucideIcon; className: string };
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
};

export function SwitchRow({
  setting,
  description,
  icon,
  checked,
  onCheckedChange,
}: SwitchRowProps) {
  const row = useRef<HTMLDivElement>(null);
  useFoundSetting(row, setting.id);
  const titleId = useId();
  const descriptionId = useId();
  const Glyph = icon?.glyph;
  return (
    <div
      ref={row}
      data-setting={setting.id}
      className="flex min-h-12 items-center gap-3 px-4 py-2.5"
    >
      {Glyph !== undefined && (
        <Glyph
          aria-hidden="true"
          className={cn("size-4 shrink-0", icon?.className)}
        />
      )}
      <div className="min-w-0 flex-1">
        <div id={titleId} className="text-item-title">
          {setting.title}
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
