import type { CostDimension, CostFilter } from "@repo/sdk";
import { Check, ChevronLeft, Plus, X } from "lucide-react";
import { type ReactNode, useState } from "react";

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
  dimensionName,
  isLabelDimension,
  toggledFilter,
  withoutFilter,
} from "~/features/insights/lib/dimensions";
import {
  type Dimensions,
  filterText,
  valuesOf,
} from "~/features/insights/lib/filter-text";
import { formatCount } from "~/lib/format";

type CostFiltersProps = {
  filters: readonly CostFilter[];
  dimensions: Dimensions;
  onChange: (filters: CostFilter[]) => void;
};

type CostFilterChipsProps = CostFiltersProps & {
  shown: readonly CostFilter[];
  onRemoving: (index: number) => void;
};

type ValuePickerProps = CostFiltersProps & {
  by: CostDimension;
  onBack: (() => void) | null;
};

const SHOWN_AT_MOST = 50;

function focusField(field: HTMLInputElement | null): void {
  field?.focus();
}

export function AddFilter({ filters, dimensions, onChange }: CostFiltersProps) {
  const [by, setBy] = useState<CostDimension | null>(null);
  return (
    <FilterPopover
      onOpen={() => {
        setBy(null);
      }}
      trigger={
        <Button variant="ghost-muted" size="sm">
          <Plus aria-hidden="true" data-icon="inline-start" />
          Filter
        </Button>
      }
    >
      {by === null ? (
        <Command label="Filter by" loop>
          <CommandInput aria-label="Filter by" placeholder="Filter by" />
          <CommandList className="max-h-none min-h-0 flex-1">
            <CommandEmpty>No match</CommandEmpty>
            <FilterDimensions
              dimensions={dimensions.filter(
                (known) => !isLabelDimension(known.by),
              )}
              onChoose={setBy}
            />
            <FilterDimensions
              heading="Labels"
              dimensions={dimensions.filter((known) =>
                isLabelDimension(known.by),
              )}
              onChoose={setBy}
            />
          </CommandList>
        </Command>
      ) : (
        <ValuePicker
          by={by}
          filters={filters}
          dimensions={dimensions}
          onChange={onChange}
          onBack={() => {
            setBy(null);
          }}
        />
      )}
    </FilterPopover>
  );
}

export function CostFilterChips({
  shown,
  filters,
  dimensions,
  onChange,
  onRemoving,
}: CostFilterChipsProps) {
  return (
    <ul aria-label="Filters" className="flex flex-wrap items-center gap-1.5">
      {shown.map((filter, index) => {
        const name = dimensionName(filter.by);
        const text = filterText(filter, dimensions);
        return (
          <li
            key={filter.by}
            data-removable-chip={filter.by}
            className="flex items-center gap-px"
          >
            <FilterPopover
              trigger={
                <Button variant="secondary" size="xs" className="max-w-72">
                  <span className="text-muted-foreground">{name}</span>
                  <span className="truncate">{text}</span>
                </Button>
              }
            >
              <ValuePicker
                by={filter.by}
                filters={filters}
                dimensions={dimensions}
                onChange={(next) => {
                  if (next.length < filters.length) {
                    onRemoving(index);
                  }
                  onChange(next);
                }}
                onBack={null}
              />
            </FilterPopover>
            <Button
              variant="ghost-muted"
              size="icon-xs"
              aria-label={`Remove the filter ${name} ${text}`}
              onClick={() => {
                onRemoving(index);
                onChange(withoutFilter(filters, filter.by));
              }}
            >
              <X aria-hidden="true" />
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

function FilterPopover({
  trigger,
  onOpen,
  children,
}: {
  trigger: ReactNode;
  onOpen?: () => void;
  children: ReactNode;
}) {
  return (
    <Popover
      onOpenChange={(open) => {
        if (open) {
          onOpen?.();
        }
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="start" size="choices">
        {children}
      </PopoverContent>
    </Popover>
  );
}

function FilterDimensions({
  heading,
  dimensions,
  onChoose,
}: {
  heading?: string;
  dimensions: Dimensions;
  onChoose: (by: CostDimension) => void;
}) {
  return dimensions.length === 0 ? null : (
    <CommandGroup heading={heading}>
      {dimensions.map(({ by }) => (
        <CommandItem
          key={by}
          value={by}
          keywords={[dimensionName(by)]}
          onSelect={() => {
            onChoose(by);
          }}
        >
          <span className="truncate">{dimensionName(by)}</span>
        </CommandItem>
      ))}
    </CommandGroup>
  );
}

function ValuePicker({
  by,
  filters,
  dimensions,
  onChange,
  onBack,
}: ValuePickerProps) {
  const [search, setSearch] = useState("");
  const name = dimensionName(by);
  const wanted = search.trim().toLowerCase();
  const chosen = filters.find((filter) => filter.by === by)?.in ?? [];
  const matching = valuesOf(dimensions, by).filter(({ name: text, detail }) =>
    `${text} ${by === "session" ? (detail ?? "") : ""}`
      .toLowerCase()
      .includes(wanted),
  );
  const left = matching.length - SHOWN_AT_MOST;
  return (
    <Command
      label={name}
      loop
      shouldFilter={false}
      onKeyDown={(event) => {
        if (event.key === "Backspace" && search === "" && onBack !== null) {
          event.preventDefault();
          onBack();
        }
      }}
    >
      {onBack !== null && (
        <Button
          variant="ghost-muted"
          size="xs"
          className="mx-1 mt-1 self-start"
          onClick={onBack}
        >
          <ChevronLeft aria-hidden="true" data-icon="inline-start" />
          {name}
        </Button>
      )}
      <CommandInput
        ref={focusField}
        aria-label={name}
        placeholder={`Find a ${name.toLowerCase()}`}
        value={search}
        onValueChange={setSearch}
      />
      <CommandList className="max-h-none min-h-0 flex-1">
        <CommandEmpty>No match in this period</CommandEmpty>
        <CommandGroup>
          {matching.slice(0, SHOWN_AT_MOST).map((value) => (
            <CommandItem
              key={JSON.stringify(value.key)}
              value={JSON.stringify(value.key)}
              onSelect={() => {
                onChange(toggledFilter(filters, { by, key: value.key }));
              }}
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate" title={value.name}>
                  {value.name}
                </span>
                {by === "session" && value.detail !== null && (
                  <span
                    className="truncate text-note-muted"
                    title={value.detail}
                  >
                    {value.detail}
                  </span>
                )}
              </span>
              {chosen.includes(value.key) && (
                <CommandShortcut>
                  <Check aria-label="Chosen" />
                </CommandShortcut>
              )}
            </CommandItem>
          ))}
        </CommandGroup>
        {left > 0 && (
          <p className="px-3 pb-2 text-note-muted">
            {formatCount(left)} more. Type to find one.
          </p>
        )}
      </CommandList>
    </Command>
  );
}
