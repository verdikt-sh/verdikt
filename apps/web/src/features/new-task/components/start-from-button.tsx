import { FolderGit2 } from "lucide-react";
import { useState } from "react";

import { ChoiceButton } from "~/components/choice-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover";
import { BranchList } from "~/features/new-task/components/branch-list";
import type { StartFrom } from "~/features/new-task/hooks/use-start-branch";

export function StartFromButton({
  repoName,
  start,
}: {
  repoName: string;
  start: StartFrom;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <ChoiceButton
          type="button"
          label="Start from"
          icon={<FolderGit2 aria-hidden="true" />}
          name={repoName}
          detail={start.name}
        />
      </PopoverTrigger>
      <PopoverContent align="start" size="branches" aria-label="Start from">
        <BranchList
          start={start}
          onChosen={() => {
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
