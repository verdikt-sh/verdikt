import { ChevronDown } from "lucide-react";
import {
  createContext,
  type RefObject,
  useContext,
  useRef,
  useState,
} from "react";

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

type ChoiceMenuProps<Value extends string> = {
  label: string;
  icon?: React.ReactNode;
  choices: readonly Choice<Value>[];
  chosen: Value | null;
  placeholder: string;
  onChoose: (value: Value) => void;
  extras?: readonly { label: string; onSelect: () => void }[];
  detail?: string | null;
  submenu?: React.ReactNode;
  more?: { label: string; choices: readonly Choice<Value>[] };
  id?: string;
  focusOnceChosen?: RefObject<HTMLElement | null>;
  opened?: { open: boolean; onOpenChange: (open: boolean) => void };
};

const CloseMenu = createContext<() => void>(() => undefined);

export function useCloseChoiceMenu(): () => void {
  return useContext(CloseMenu);
}

export function ChoiceButton({
  label,
  icon,
  name,
  detail,
  ...props
}: React.ComponentProps<typeof Button> & {
  label: string;
  icon: React.ReactNode;
  name: string;
  detail: string | null;
}) {
  return (
    <Button
      variant="ghost-muted"
      size="prompt-choice"
      className="max-w-full min-w-0 shrink"
      aria-label={`${label}: ${detail === null ? name : `${name} ${detail}`}`}
      {...props}
    >
      {icon}
      <span className="truncate text-foreground">{name}</span>
      {detail !== null && (
        <span className="min-w-0 shrink-9999 truncate font-mono text-muted-foreground">
          {` ${detail}`}
        </span>
      )}
      <ChevronDown
        aria-hidden="true"
        data-icon="inline-end"
        className="size-3 opacity-60"
      />
    </Button>
  );
}

function ChoiceItem<Value extends string>({
  choice,
}: {
  choice: Choice<Value>;
}) {
  return (
    <DropdownMenuRadioItem value={choice.value} variant="choice">
      {choice.icon}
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

export function ChoiceMenu<Value extends string>({
  label,
  icon,
  choices,
  chosen,
  placeholder,
  onChoose,
  extras = [],
  detail = null,
  submenu = null,
  more,
  id,
  focusOnceChosen,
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
  const [shown, setShown] = useState(false);
  const open = useRef(false);
  const chose = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const show = (next: boolean): void => {
    open.current = next;
    if (next) {
      chose.current = false;
    }
    setShown(next);
    opened?.onOpenChange(next);
  };
  const closeChosen = (): void => {
    show(false);
    chose.current = true;
  };
  const name = current?.label ?? placeholder;
  return (
    <DropdownMenu
      modal={false}
      open={opened?.open ?? shown}
      onOpenChange={show}
    >
      <DropdownMenuTrigger asChild>
        <ChoiceButton
          ref={trigger}
          id={id}
          label={label}
          icon={icon}
          name={name}
          detail={detail}
        />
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
          } else if (chose.current && focusOnceChosen !== undefined) {
            event.preventDefault();
            focusOnceChosen.current?.focus();
          }
        }}
      >
        <DropdownMenuLabel variant="choice">{label}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={current?.value ?? ""}
          onValueChange={(value) => {
            const picked = offered.find((choice) => choice.value === value);
            if (picked !== undefined) {
              chose.current = true;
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
        {submenu !== null && (
          <>
            <DropdownMenuSeparator />
            <CloseMenu value={closeChosen}>{submenu}</CloseMenu>
          </>
        )}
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
