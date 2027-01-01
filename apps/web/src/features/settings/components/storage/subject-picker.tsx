import "~/features/settings/components/storage/subject-picker.css";
import type { StorageException } from "@repo/sdk";
import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "~/components/ui/command";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover";
import { formatCount } from "~/lib/format";

const SHOWN_AT_MOST = 50;

export type SubjectOption = {
  id: string;
  label: string;
  subject: StorageException["subject"];
};

type SubjectPickerProps = {
  label: string;
  chosen: SubjectOption;
  subjects: readonly SubjectOption[];
  onChoose: (subject: SubjectOption) => void;
};

function SubjectChoices({
  label,
  chosen,
  subjects,
  onChoose,
}: SubjectPickerProps) {
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const matching = subjects.filter((subject) =>
    subject.label.toLowerCase().includes(wanted),
  );
  const left = matching.length - SHOWN_AT_MOST;
  return (
    <Command label={label} loop shouldFilter={false} defaultValue={chosen.id}>
      <CommandInput
        aria-label={label}
        placeholder="Find a teammate or a repository"
        value={search}
        onValueChange={setSearch}
      />
      <CommandList className="max-h-none min-h-0 flex-1">
        <CommandEmpty>No match</CommandEmpty>
        <CommandGroup>
          {matching.slice(0, SHOWN_AT_MOST).map((subject) => (
            <CommandItem
              key={subject.id}
              value={subject.id}
              onSelect={() => {
                onChoose(subject);
              }}
            >
              <span title={subject.label} className="truncate">
                {subject.label}
              </span>
              {subject.id === chosen.id ? (
                <CommandShortcut>
                  <Check aria-label="Chosen" />
                </CommandShortcut>
              ) : null}
            </CommandItem>
          ))}
        </CommandGroup>
        {left > 0 ? (
          <p className="px-3 pb-2 text-note-muted">
            {formatCount(left)} more. Type to find one.
          </p>
        ) : null}
      </CommandList>
    </Command>
  );
}

export function SubjectPicker({ onChoose, ...picker }: SubjectPickerProps) {
  const { label, chosen } = picker;
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Popover modal open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          aria-label={`${label} ${chosen.label}`}
          className="max-w-70 min-w-0"
        >
          <span className="truncate">{chosen.label}</span>
          <ChevronDown
            aria-hidden="true"
            className="text-muted-foreground"
            data-icon="inline-end"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" size="branches">
        <SubjectChoices
          {...picker}
          onChoose={(subject) => {
            onChoose(subject);
            setIsOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
