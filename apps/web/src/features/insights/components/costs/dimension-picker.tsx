import type { CostDimension } from "@repo/sdk";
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
import {
  type DimensionGroups,
  dimensionName,
} from "~/features/insights/lib/dimensions";

type DimensionPickerProps = {
  label: string;
  chosen: CostDimension | null;
  groups: DimensionGroups;
  without?: CostDimension;
  onChoose: (by: CostDimension) => void;
  onChooseNothing?: () => void;
};

type ChoicesProps = {
  heading?: string;
  dimensions: readonly CostDimension[];
  chosen: CostDimension | null;
  onChoose: (by: CostDimension) => void;
};

type ChoiceProps = {
  value: string;
  name: string;
  isChosen: boolean;
  onChoose: () => void;
};

const NOTHING = "nothing";

const NOTHING_NAME = "Nothing";

export function DimensionPicker({
  label,
  chosen,
  groups,
  without,
  onChoose,
  onChooseNothing,
}: DimensionPickerProps) {
  const [open, setOpen] = useState(false);
  const choose = (by: CostDimension) => {
    onChoose(by);
    setOpen(false);
  };
  const others = (dimensions: readonly CostDimension[]) =>
    dimensions.filter((by) => by !== without);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="max-w-44">
          <span className="text-muted-foreground">{label}</span>
          <span className="truncate">
            {chosen === null ? NOTHING_NAME : dimensionName(chosen)}
          </span>
          <ChevronDown
            aria-hidden="true"
            className="text-muted-foreground"
            data-icon="inline-end"
          />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" size="choices">
        <Command label={label} loop defaultValue={chosen ?? NOTHING}>
          <CommandInput aria-label={label} placeholder="Search" />
          <CommandList fades className="max-h-none min-h-0 flex-1">
            <CommandEmpty>No match</CommandEmpty>
            {onChooseNothing !== undefined && (
              <CommandGroup>
                <Choice
                  value={NOTHING}
                  name={NOTHING_NAME}
                  isChosen={chosen === null}
                  onChoose={() => {
                    onChooseNothing();
                    setOpen(false);
                  }}
                />
              </CommandGroup>
            )}
            <Choices
              dimensions={others(groups.work)}
              chosen={chosen}
              onChoose={choose}
            />
            <Choices
              heading="Labels"
              dimensions={others(groups.labels)}
              chosen={chosen}
              onChoose={choose}
            />
            <Choices
              heading="Dates"
              dimensions={others(groups.dates)}
              chosen={chosen}
              onChoose={choose}
            />
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

function Choices({ heading, dimensions, chosen, onChoose }: ChoicesProps) {
  return dimensions.length === 0 ? null : (
    <CommandGroup heading={heading}>
      {dimensions.map((by) => (
        <Choice
          key={by}
          value={by}
          name={dimensionName(by)}
          isChosen={by === chosen}
          onChoose={() => {
            onChoose(by);
          }}
        />
      ))}
    </CommandGroup>
  );
}

function Choice({ value, name, isChosen, onChoose }: ChoiceProps) {
  return (
    <CommandItem value={value} keywords={[name]} onSelect={onChoose}>
      <span className="truncate">{name}</span>
      {isChosen && (
        <CommandShortcut>
          <Check aria-label="Chosen" />
        </CommandShortcut>
      )}
    </CommandItem>
  );
}
