import { SHORTCUTS } from "@repo/sdk/electron-bridge";

import { Page, PageHeader } from "~/components/app-shell/page";
import { ShortcutsTable } from "~/features/settings/components/shortcuts-table";
import { hostPlatform } from "~/lib/host";

export function ShortcutsContainer() {
  return (
    <Page>
      <PageHeader
        title="Shortcuts"
        description="Fixed: they never change without warning. Every ⌘ shortcut also works while Claude has focus, except ⌘W; Esc, ⌘↵ and U stay with Claude."
      />
      <ShortcutsTable shortcuts={SHORTCUTS} platform={hostPlatform} />
    </Page>
  );
}
