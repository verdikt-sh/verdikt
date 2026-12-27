import { Search } from "lucide-react";

import { Stage } from "~/components/ui/stage";

type ArchivedEmptyProps = { query: string; filtered: boolean };

export function ArchivedEmpty({ query, filtered }: ArchivedEmptyProps) {
  const searching = query.trim() !== "";

  return (
    <Stage>
      <div className="flex flex-col items-center px-8 text-center">
        <Search aria-hidden="true" className="size-5 text-muted-foreground" />
        <div className="mt-3 text-item-title">
          {searching
            ? `Nothing archived matches “${query.trim()}”`
            : filtered
              ? "Nothing archived here"
              : "Nothing archived"}
        </div>
        <p className="mt-1 max-w-[340px] text-row-muted">
          {searching
            ? "The search covers the names of archived tasks, automations, flow conversations and sessions, the labels of tasks, and the dates of runs."
            : filtered
              ? "Pick All to see everything that is archived."
              : "Archive a task from its “…” menu or a right-click. Its documents and its branch are kept."}
        </p>
      </div>
    </Stage>
  );
}
