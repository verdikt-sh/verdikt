import { FolderOpen } from "lucide-react";
import { useDeferredValue, useState } from "react";

import { useToolFiles } from "~/api/tool.queries";
import { LoadingIndicator } from "~/components/loading-indicator";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "~/components/ui/command";
import { InputGroupButton } from "~/components/ui/input-group";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover";
import { createFileSearch } from "~/lib/fuzzy-match";
import { MESSAGES } from "~/lib/messages";

const SHOWN = 60;

const NO_FILES: readonly string[] = [];

function isHidden(path: string): boolean {
  return path.startsWith(".");
}

function offeredFirst(files: readonly string[]): string[] {
  const shown = files.filter((path) => !isHidden(path)).slice(0, SHOWN);
  return shown.length === SHOWN
    ? shown
    : [...shown, ...files.filter(isHidden)].slice(0, SHOWN);
}

function FileList({
  repoId,
  onPick,
}: {
  repoId: string;
  onPick: (path: string) => void;
}) {
  const [typed, setTyped] = useState("");
  const query = useDeferredValue(typed).trim();
  const { files, failed } = useToolFiles(repoId);
  const known = files ?? NO_FILES;
  const search = createFileSearch(known);
  const shown =
    query === ""
      ? offeredFirst(known)
      : search.search(query).matches.map(({ path }) => path);
  return (
    <Command shouldFilter={false} loop label="Files">
      <CommandInput
        placeholder="Find a file"
        value={typed}
        onValueChange={setTyped}
      />
      <CommandList>
        {files === null && !failed ? (
          <LoadingIndicator />
        ) : (
          <CommandEmpty>
            {failed ? MESSAGES["TOOL.FILES_NOT_READ"].text : "No file matches."}
          </CommandEmpty>
        )}
        {shown.length > 0 && (
          <CommandGroup>
            {shown.map((path) => (
              <CommandItem
                key={path}
                value={path}
                title={path}
                onSelect={() => {
                  onPick(path);
                }}
              >
                <span className="truncate font-mono text-menu-item">
                  {path}
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}

export function FilePicker({
  repoId,
  onPick,
}: {
  repoId: string;
  onPick: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <InputGroupButton size="icon-xs" aria-label="Pick a file">
          <FolderOpen aria-hidden="true" />
        </InputGroupButton>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        size="files"
        aria-label="Pick a file"
        onClick={(event) => {
          event.stopPropagation();
        }}
      >
        <FileList
          repoId={repoId}
          onPick={(path) => {
            onPick(path);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
