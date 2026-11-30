import { Search } from "lucide-react";

import { Stage } from "~/components/ui/stage";

export function ArchivedEmpty({ query }: { query: string }) {
  const searching = query.trim() !== "";

  return (
    <Stage>
      <div className="flex flex-col items-center px-8 text-center">
        <Search aria-hidden="true" className="size-5 text-muted-foreground" />
        <div className="mt-3 text-item-title">
          {searching
            ? `Nothing archived matches “${query.trim()}”`
            : "Nothing archived"}
        </div>
        <p className="mt-1 max-w-[340px] text-row-muted">
          {searching
            ? "The search covers the names of archived tasks and sessions."
            : "Archive a task from its “…” menu or a right-click. Its documents and its branch are kept."}
        </p>
      </div>
    </Stage>
  );
}
