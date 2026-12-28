import { cva, type VariantProps } from "class-variance-authority";
import { Command as CommandPrimitive } from "cmdk";
import { SearchIcon } from "lucide-react";
import type * as React from "react";

import { Dialog, DialogContent, DialogTitle } from "~/components/ui/dialog";
import { InputGroup, InputGroupAddon } from "~/components/ui/input-group";
import { cn } from "~/lib/cn";

const COMMAND_SURFACES = {
  popover: "size-full overflow-hidden bg-popover p-1 text-popover-foreground",
  page: "gap-1",
} as const;

function Command({
  className,
  surface = "popover",
  ...props
}: React.ComponentProps<typeof CommandPrimitive> & {
  surface?: keyof typeof COMMAND_SURFACES;
}) {
  return (
    <CommandPrimitive
      data-slot="command"
      data-surface={surface}
      className={cn("flex flex-col", COMMAND_SURFACES[surface], className)}
      {...props}
    />
  );
}

type CommandDialogProps = Omit<
  React.ComponentProps<typeof CommandPrimitive>,
  "shouldFilter" | "loop"
> & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  returnFocusTo?: HTMLElement | null;
  onCloseAutoFocus?: (event: Event) => void;
};

function CommandDialog({
  open,
  onOpenChange,
  title = "Command menu",
  returnFocusTo,
  onCloseAutoFocus,
  className,
  children,
  ...props
}: CommandDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-slot="command-menu"
        layout="flush"
        showCloseButton={false}
        returnFocusTo={returnFocusTo ?? null}
        onCloseAutoFocus={onCloseAutoFocus}
        aria-describedby={undefined}
        className="top-[16%] translate-y-0 overflow-hidden rounded-xl sm:max-w-[640px]"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <Command
          shouldFilter={false}
          loop
          label={title}
          className={className}
          {...props}
        >
          {children}
        </Command>
      </DialogContent>
    </Dialog>
  );
}

function CommandInput({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Input>) {
  return (
    <div data-slot="command-input-wrapper" className="p-1 pb-0">
      <InputGroup className="h-8 rounded-lg border-input/30 bg-input/30 shadow-none">
        <CommandPrimitive.Input
          data-slot="command-input"
          className={cn(
            "w-full bg-transparent pr-2 text-sm outline-hidden placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}
          {...props}
        />
        <InputGroupAddon className="pl-2">
          <SearchIcon className="size-4 shrink-0 opacity-50" />
        </InputGroupAddon>
      </InputGroup>
    </div>
  );
}

function CommandList({
  className,
  fades = false,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.List> & { fades?: boolean }) {
  return (
    <CommandPrimitive.List
      data-slot="command-list"
      className={cn(
        "no-scrollbar max-h-72 scroll-py-1 overflow-x-hidden overflow-y-auto outline-none",
        fades && "more-to-scroll-y",
        className,
      )}
      {...props}
    />
  );
}

function CommandEmpty({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Empty>) {
  return (
    <CommandPrimitive.Empty
      data-slot="command-empty"
      className={cn("py-6 text-center text-sm", className)}
      {...props}
    />
  );
}

function CommandGroup({
  className,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Group>) {
  return (
    <CommandPrimitive.Group
      data-slot="command-group"
      className={cn(
        "overflow-hidden p-1 text-foreground **:[[cmdk-group-heading]]:px-2 **:[[cmdk-group-heading]]:py-1.5 **:[[cmdk-group-heading]]:text-xs **:[[cmdk-group-heading]]:font-medium **:[[cmdk-group-heading]]:text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

const commandItemVariants = cva(
  "relative flex h-8 cursor-pointer items-center gap-2.5 rounded-lg px-2 text-[13px] outline-hidden select-none data-[disabled=true]:pointer-events-none data-[disabled=true]:text-muted-foreground data-selected:bg-muted data-selected:text-foreground data-selected:**:data-[slot=kbd]:bg-foreground/10 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-[15px]",
  {
    variants: {
      faded: {
        true: "text-muted-foreground data-selected:text-muted-foreground [&_svg]:opacity-60",
        false: "",
      },
      shape: {
        row: "",
        card: "h-auto flex-col items-stretch gap-0.5 border bg-card px-3 py-2 data-selected:border-ring data-selected:bg-accent/50",
      },
    },
    defaultVariants: {
      faded: false,
      shape: "row",
    },
  },
);

function CommandItem({
  className,
  faded,
  shape,
  ...props
}: React.ComponentProps<typeof CommandPrimitive.Item> &
  VariantProps<typeof commandItemVariants>) {
  return (
    <CommandPrimitive.Item
      data-slot="command-item"
      data-faded={faded === true ? "true" : undefined}
      className={cn(commandItemVariants({ faded, shape }), className)}
      {...props}
    />
  );
}

function CommandShortcut({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="command-shortcut"
      className={cn(
        "ml-auto flex shrink-0 items-center gap-1.5 pl-3 text-[11.5px] text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

export {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
};
