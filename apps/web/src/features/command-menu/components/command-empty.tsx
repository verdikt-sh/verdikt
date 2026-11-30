import { SearchX } from "lucide-react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { hostPlatform } from "~/lib/host";

type CommandEmptyProps = { query: string };

export function CommandEmpty({ query }: CommandEmptyProps) {
  return (
    <div
      role="status"
      className="flex flex-col items-center px-6 py-10 text-center"
    >
      <SearchX aria-hidden="true" className="size-5 text-muted-foreground" />
      <div className="mt-2.5 text-item-title">No results for “{query}”</div>
      <p className="mt-1 text-row-muted">
        {hostPlatform === null ? (
          "This menu"
        ) : (
          <ShortcutHint id="command-menu" form="text" />
        )}{" "}
        searches the names of tasks, sessions, documents and pages.
      </p>
    </div>
  );
}
