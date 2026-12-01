import type { ShortcutId } from "@repo/sdk/electron-bridge";

import { Kbd, KbdGroup } from "~/components/ui/kbd";
import { hostPlatform } from "~/lib/host";
import { shortcutKeys, shortcutText } from "~/lib/shortcut-keys";

type ShortcutHintProps = {
  id: ShortcutId;
  platform?: string | null;
  tone?: React.ComponentProps<typeof Kbd>["tone"];
  form?: "keys" | "text";
  className?: string;
};

export function ShortcutHint({
  id,
  platform = hostPlatform,
  tone = "default",
  form = "keys",
  className,
}: ShortcutHintProps) {
  if (platform === null) {
    return null;
  }
  if (form === "text") {
    return <span className={className}>{shortcutText(id, platform)}</span>;
  }
  return (
    <KbdGroup tone={tone} className={className}>
      {shortcutKeys(id, platform).map((key) => (
        <Kbd key={key} tone={tone}>
          {key}
        </Kbd>
      ))}
    </KbdGroup>
  );
}
