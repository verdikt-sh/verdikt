import { SearchX } from "lucide-react";

import { useKeymap } from "~/components/app-shell/keymap-provider";
import { shortcutText } from "~/lib/shortcut-keys";

type CommandEmptyProps = { query: string };

export function CommandEmpty({ query }: CommandEmptyProps) {
  const keys = shortcutText("command-menu", useKeymap());
  return (
    <div
      role="status"
      className="flex flex-col items-center px-6 py-10 text-center"
    >
      <SearchX aria-hidden="true" className="size-5 text-muted-foreground" />
      <div className="mt-2.5 text-item-title">No results for “{query}”</div>
      <p className="mt-1 text-row-muted">
        {keys === "" ? "This menu" : keys} searches the names of tasks,
        sessions, documents and pages.
      </p>
    </div>
  );
}
