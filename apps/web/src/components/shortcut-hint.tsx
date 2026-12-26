import type { ShortcutId } from "@repo/sdk/electron-bridge";

import { useKeymap } from "~/components/app-shell/keymap-provider";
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
  const keymap = useKeymap(platform);
  const keys = shortcutKeys(id, keymap);
  if (keys.length === 0) {
    return null;
  }
  if (form === "text") {
    return <span className={className}>{shortcutText(id, keymap)}</span>;
  }
  return (
    <KbdGroup tone={tone} className={className}>
      {keys.map((key) => (
        <Kbd key={key} tone={tone}>
          {key}
        </Kbd>
      ))}
    </KbdGroup>
  );
}
