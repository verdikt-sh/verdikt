import { SHORTCUTS } from "@repo/sdk/electron-bridge";

import { Page, PageHeader } from "~/components/app-shell/page";
import { ShortcutsTable } from "~/features/settings/components/shortcuts-table";
import { hostPlatform } from "~/lib/host";
import { shortcutText } from "~/lib/shortcut-keys";

function describeShortcuts(platform: string): string {
  const modifier = platform === "darwin" ? "⌘ and ⌃" : "Ctrl";
  const closeTab = shortcutText("close-tab", platform);
  const confirm = shortcutText("confirm", platform);
  return `Fixed: they never change without warning. Every ${modifier} shortcut also works while Claude has focus, except ${closeTab}; Esc, ${confirm} and U stay with Claude.`;
}

export function ShortcutsContainer() {
  return (
    <Page>
      <PageHeader
        title="Shortcuts"
        description={describeShortcuts(hostPlatform ?? "darwin")}
      />
      <ShortcutsTable shortcuts={SHORTCUTS} platform={hostPlatform} />
    </Page>
  );
}
