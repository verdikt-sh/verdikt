import { ChevronDown } from "lucide-react";
import { useRef } from "react";

import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemDescription,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import type { Choice } from "~/lib/choices";
import { hostPlatform } from "~/lib/host";
import { pressesShortcut } from "~/lib/shortcut-keys";

type ChoiceMenuProps<Value extends string> = {
  label: string;
  icon?: React.ReactNode;
  choices: readonly Choice<Value>[];
  chosen: Value | null;
  placeholder: string;
  onChoose: (value: Value) => void;
  extras?: readonly { label: string; onSelect: () => void }[];
  more?: { label: string; choices: readonly Choice<Value>[] };
  id?: string;
  opened?: { open: boolean; onOpenChange: (open: boolean) => void };
};

function ChoiceItem<Value extends string>({
  choice,
}: {
  choice: Choice<Value>;
}) {
  return (
    <DropdownMenuRadioItem value={choice.value} variant="choice">
      <span className="flex min-w-0 flex-1 flex-col">
        <span>
          {choice.label}
          {choice.detail !== undefined && (
            <span className="text-muted-foreground"> {choice.detail}</span>
          )}
        </span>
        {choice.description !== null && (
          <DropdownMenuItemDescription>
            {choice.description}
          </DropdownMenuItemDescription>
        )}
      </span>
    </DropdownMenuRadioItem>
  );
}

function TriggerLeavingConfirm({
  onKeyDown,
  ...props
}: React.ComponentProps<typeof Button>) {
  return (
    <Button
      {...props}
      onKeyDown={(event) => {
        if (
          hostPlatform !== null &&
          pressesShortcut(event.nativeEvent, {
            id: "confirm",
            platform: hostPlatform,
          })
        ) {
          return;
        }
        onKeyDown?.(event);
      }}
    />
  );
}

export function ChoiceMenu<Value extends string>({
  label,
  icon,
  choices,
  chosen,
  placeholder,
  onChoose,
  extras = [],
  more,
  id,
  opened,
}: ChoiceMenuProps<Value>) {
  const older = more?.choices ?? [];
  const listed =
    chosen === null ||
    [...choices, ...older].some((choice) => choice.value === chosen)
      ? choices
      : [...choices, { value: chosen, label: chosen, description: null }];
  const offered = [...listed, ...older];
  const current = offered.find((choice) => choice.value === chosen) ?? null;
  const open = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <DropdownMenu
      modal={false}
      {...(opened !== undefined && { open: opened.open })}
      onOpenChange={(next) => {
        open.current = next;
        opened?.onOpenChange(next);
      }}
    >
      <DropdownMenuTrigger asChild>
        <TriggerLeavingConfirm
          ref={trigger}
          id={id}
          variant="ghost-muted"
          size="prompt-choice"
          className="max-w-full"
          aria-label={`${label}: ${current?.label ?? placeholder}`}
        >
          {icon}
          <span className="truncate text-foreground">
            {current?.label ?? placeholder}
          </span>
          <ChevronDown
            aria-hidden="true"
            data-icon="inline-end"
            className="size-3 opacity-60"
          />
        </TriggerLeavingConfirm>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-72"
        onPointerDownOutside={(event) => {
          if (
            event.target instanceof Node &&
            trigger.current?.contains(event.target) === true
          ) {
            event.preventDefault();
          }
        }}
        onCloseAutoFocus={(event) => {
          if (open.current) {
            event.preventDefault();
          }
        }}
      >
        <DropdownMenuLabel variant="choice">{label}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={current?.value ?? ""}
          onValueChange={(value) => {
            const picked = offered.find((choice) => choice.value === value);
            if (picked !== undefined) {
              onChoose(picked.value);
            }
          }}
        >
          {listed.map((choice) => (
            <ChoiceItem key={choice.value} choice={choice} />
          ))}
          {more !== undefined && older.length > 0 && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>{more.label}</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {older.map((choice) => (
                  <ChoiceItem key={choice.value} choice={choice} />
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
        </DropdownMenuRadioGroup>
        {extras.length > 0 && (
          <>
            {listed.length > 0 && <DropdownMenuSeparator />}
            {extras.map((extra) => (
              <DropdownMenuItem
                key={extra.label}
                variant="choice"
                onSelect={extra.onSelect}
              >
                {extra.label}
              </DropdownMenuItem>
            ))}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
