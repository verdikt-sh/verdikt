import { type RefObject, useRef } from "react";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { cn } from "~/lib/cn";

export type SelectOption = { id: string; label: string; heading?: string };

type PlainSelectProps<Option extends SelectOption> = {
  label: string;
  value: string;
  options: readonly Option[];
  control?: RefObject<HTMLButtonElement | null> | undefined;
  className?: string;
  align?: "start" | "end";
  saysChoice?: boolean;
  onChoose: (option: Option, opener: HTMLElement | null) => void;
};

export function PlainSelect<Option extends SelectOption>({
  label,
  value,
  options,
  control,
  className,
  align = "end",
  saysChoice = false,
  onChoose,
}: PlainSelectProps<Option>) {
  const own = useRef<HTMLButtonElement>(null);
  const trigger = control ?? own;
  const shown = options.find(({ id }) => id === value)?.label ?? "";
  const groups = [...Map.groupBy(options, ({ heading }) => heading ?? null)];
  return (
    <Select
      value={value}
      onValueChange={(chosen) => {
        const option = options.find(({ id }) => id === chosen);
        if (option !== undefined) {
          onChoose(option, trigger.current);
        }
      }}
    >
      <SelectTrigger
        ref={trigger}
        size="item"
        aria-label={saysChoice ? `${label} ${shown}` : label}
        className={cn("max-w-70 min-w-0", className)}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align={align}>
        {groups.map(([heading, held]) => (
          <SelectGroup key={heading ?? ""}>
            {heading === null ? null : <SelectLabel>{heading}</SelectLabel>}
            {held.map(({ id, label: text }) => (
              <SelectItem key={id} value={id}>
                {text}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
