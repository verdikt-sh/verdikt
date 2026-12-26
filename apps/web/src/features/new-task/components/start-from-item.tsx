import { useState } from "react";

import { useCloseChoiceMenu } from "~/components/choice-menu";
import {
  DropdownMenuPortal,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "~/components/ui/dropdown-menu";
import { BranchList } from "~/features/new-task/components/branch-list";
import {
  type StartFrom,
  useStartName,
} from "~/features/new-task/hooks/use-start-branch";

export function StartFromItem({ start }: { start: StartFrom }) {
  const close = useCloseChoiceMenu();
  const name = useStartName(start);
  const [open, setOpen] = useState(false);
  return (
    <DropdownMenuSub open={open} onOpenChange={setOpen}>
      <DropdownMenuSubTrigger
        variant="choice"
        aria-haspopup="dialog"
        onPointerMove={(event) => {
          if (open) {
            event.preventDefault();
          }
        }}
      >
        <span className="shrink-0">Start from</span>
        <span className="ml-auto min-w-0 truncate font-mono text-note-muted">
          {name}
        </span>
      </DropdownMenuSubTrigger>
      <DropdownMenuPortal>
        <DropdownMenuSubContent
          size="branches"
          role="dialog"
          aria-label="Start from"
          aria-orientation={undefined}
        >
          <BranchList start={start} onChosen={close} />
        </DropdownMenuSubContent>
      </DropdownMenuPortal>
    </DropdownMenuSub>
  );
}
