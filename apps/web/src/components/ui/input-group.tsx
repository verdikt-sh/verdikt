"use client";

import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Textarea, textareaText } from "~/components/ui/textarea";
import { cn } from "~/lib/cn";

const inputGroupVariants = cva(
  "group/input-group relative flex w-full min-w-0 items-center border outline-none in-data-[slot=combobox-content]:focus-within:border-inherit in-data-[slot=combobox-content]:focus-within:ring-0 has-disabled:bg-input/50 has-disabled:opacity-50 has-[[data-slot][aria-invalid=true]]:border-destructive has-[[data-slot][aria-invalid=true]]:ring-3 has-[[data-slot][aria-invalid=true]]:ring-destructive/20 has-[>[data-align=block-end]]:h-auto has-[>[data-align=block-end]]:flex-col has-[>[data-align=block-start]]:h-auto has-[>[data-align=block-start]]:flex-col has-[>[data-align=toolbar]]:h-auto has-[>[data-align=toolbar]]:flex-col has-[>textarea]:h-auto has-[>[data-slot=input-group-mirrored]]:h-auto dark:has-disabled:bg-input/80 dark:has-[[data-slot][aria-invalid=true]]:ring-destructive/40 has-[>[data-align=block-end]]:[&>input]:pt-3 has-[>[data-align=block-start]]:[&>input]:pb-3 has-[>[data-align=inline-end]]:[&>input]:pr-1.5 has-[>[data-align=inline-start]]:[&>input]:pl-1.5",
  {
    variants: {
      variant: {
        default:
          "h-8 rounded-lg border-input has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot=input-group-control]:focus-visible]:ring-3 has-[[data-slot=input-group-control]:focus-visible]:ring-ring/50 dark:bg-input/30",
        field:
          "h-auto rounded-lg border-input focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30",
        prompt:
          "rounded-xl bg-card shadow-xs focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20",
        list: "h-8 rounded-lg border-input/30 bg-input/30 *:data-[slot=input-group-control]:text-prompt",
        search:
          "h-7 gap-2 rounded-md border-input bg-background px-2 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30 dark:bg-input/20 *:data-[slot=input-group-control]:h-auto *:data-[slot=input-group-control]:px-0 *:data-[slot=input-group-control]:text-row",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function InputGroup({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof inputGroupVariants>) {
  return (
    <div
      data-slot="input-group"
      data-variant={variant}
      role="group"
      className={cn(inputGroupVariants({ variant }), className)}
      {...props}
    />
  );
}

const inputGroupAddonVariants = cva(
  "flex h-auto cursor-text items-center justify-center gap-2 py-1.5 text-sm font-medium text-muted-foreground select-none group-data-[disabled=true]/input-group:opacity-50 [&>kbd]:rounded-[calc(var(--radius)-5px)] [&>svg:not([class*='size-'])]:size-4",
  {
    variants: {
      align: {
        "inline-start":
          "order-first pl-2 has-[>button]:ml-[-0.3rem] has-[>kbd]:ml-[-0.15rem]",
        "inline-end":
          "order-last pr-2 has-[>button]:mr-[-0.3rem] has-[>kbd]:mr-[-0.15rem]",
        "block-start":
          "order-first w-full justify-start px-2.5 pt-2 group-has-[>input]/input-group:pt-2 [.border-b]:pb-2",
        "block-end":
          "order-last w-full justify-start px-2.5 pb-2 group-has-[>input]/input-group:pb-2 [.border-t]:pt-2",
        toolbar:
          "order-last w-full cursor-default justify-start gap-0.5 border-t px-2 py-1.5 font-normal",
        header:
          "order-first w-full cursor-default flex-wrap justify-start gap-1.5 border-b px-3 py-2 font-normal",
      },
    },
    defaultVariants: {
      align: "inline-start",
    },
  },
);

function InputGroupAddon({
  className,
  align = "inline-start",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof inputGroupAddonVariants>) {
  return (
    <div
      role="group"
      data-slot="input-group-addon"
      data-align={align}
      className={cn(inputGroupAddonVariants({ align }), className)}
      onClick={(e) => {
        if (e.target instanceof Element && e.target.closest("button")) {
          return;
        }
        e.currentTarget.parentElement?.querySelector("input")?.focus();
      }}
      {...props}
    />
  );
}

const inputGroupButtonVariants = cva(
  "flex items-center gap-2 text-sm shadow-none",
  {
    variants: {
      size: {
        xs: "h-6 gap-1 rounded-[calc(var(--radius)-3px)] px-1.5 [&>svg:not([class*='size-'])]:size-3.5",
        sm: "",
        "icon-xs":
          "size-6 rounded-[calc(var(--radius)-3px)] p-0 has-[>svg]:p-0",
        "icon-sm": "size-8 p-0 has-[>svg]:p-0",
      },
    },
    defaultVariants: {
      size: "xs",
    },
  },
);

function InputGroupButton({
  className,
  type = "button",
  variant = "ghost",
  size = "xs",
  ...props
}: Omit<React.ComponentProps<typeof Button>, "size"> &
  VariantProps<typeof inputGroupButtonVariants>) {
  return (
    <Button
      type={type}
      data-size={size}
      variant={variant}
      className={cn(inputGroupButtonVariants({ size }), className)}
      {...props}
    />
  );
}

function InputGroupText({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "flex items-center gap-2 text-sm text-muted-foreground [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    />
  );
}

function InputGroupInput({
  className,
  ...props
}: React.ComponentProps<typeof Input>) {
  return (
    <Input
      data-slot="input-group-control"
      className={cn(
        "flex-1 rounded-none border-0 bg-transparent shadow-none ring-0 focus-visible:ring-0 disabled:bg-transparent aria-invalid:ring-0 dark:bg-transparent dark:disabled:bg-transparent",
        className,
      )}
      {...props}
    />
  );
}

const INPUT_GROUP_TEXT_BOX = {
  default: "px-2.5 py-2",
  prompt: "px-4 pt-3.5 pb-2",
} as const;

const inputGroupTextareaVariants = cva(
  "flex-1 resize-none rounded-none border-0 bg-transparent shadow-none ring-0 focus-visible:ring-0 disabled:bg-transparent aria-invalid:ring-0 dark:bg-transparent dark:disabled:bg-transparent",
  {
    variants: {
      size: {
        default: INPUT_GROUP_TEXT_BOX.default,
        prompt: `min-h-26.5 ${INPUT_GROUP_TEXT_BOX.prompt}`,
      },
    },
    defaultVariants: {
      size: "default",
    },
  },
);

function InputGroupTextarea({
  className,
  size = "default",
  ...props
}: Omit<React.ComponentProps<"textarea">, "size"> &
  VariantProps<typeof inputGroupTextareaVariants>) {
  return (
    <Textarea
      data-slot="input-group-control"
      text={size}
      className={cn(inputGroupTextareaVariants({ size }), className)}
      {...props}
    />
  );
}

type TextareaSize = keyof typeof INPUT_GROUP_TEXT_BOX;

const LAST_LINE_KEEPER = "\u200B";

const MIRRORED_TEXT_FLOW =
  "wrap-break-word whitespace-pre-wrap [scrollbar-gutter:stable]";

function InputGroupMirroredTextarea({
  mirror,
  size = "default",
  className,
  onScroll,
  ref,
  ...props
}: Omit<React.ComponentProps<typeof InputGroupTextarea>, "size"> & {
  mirror: React.ReactNode;
  size?: TextareaSize;
}) {
  const mirrorRef = React.useRef<HTMLDivElement>(null);
  const fieldRef = React.useRef<HTMLTextAreaElement>(null);

  React.useLayoutEffect(() => {
    if (mirrorRef.current !== null && fieldRef.current !== null) {
      mirrorRef.current.scrollTop = fieldRef.current.scrollTop;
    }
  });

  React.useImperativeHandle<
    HTMLTextAreaElement | null,
    HTMLTextAreaElement | null
  >(ref, () => fieldRef.current, []);

  return (
    <div
      data-slot="input-group-mirrored"
      className="relative flex w-full min-w-0"
    >
      <div
        ref={mirrorRef}
        aria-hidden="true"
        data-slot="input-group-mirror"
        className={`${cn(
          `pointer-events-none absolute inset-0 overflow-hidden ${MIRRORED_TEXT_FLOW}`,
          INPUT_GROUP_TEXT_BOX[size],
        )} ${textareaText(size)}`}
      >
        {mirror}
        {LAST_LINE_KEEPER}
      </div>
      <InputGroupTextarea
        ref={fieldRef}
        size={size}
        className={cn(
          `relative ${MIRRORED_TEXT_FLOW} text-transparent caret-foreground`,
          className,
        )}
        onScroll={(event) => {
          if (mirrorRef.current !== null) {
            mirrorRef.current.scrollTop = event.currentTarget.scrollTop;
          }
          onScroll?.(event);
        }}
        {...props}
      />
    </div>
  );
}

export {
  InputGroup,
  InputGroupMirroredTextarea,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
  InputGroupInput,
  InputGroupTextarea,
};
