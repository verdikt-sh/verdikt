import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { DropHint } from "~/components/ui/drop-hint";
import { InputGroupMirroredTextarea } from "~/components/ui/input-group";
import { cn } from "~/lib/cn";

const promptFieldVariants = cva("group/prompt-field relative flex w-full", {
  variants: { size: { grow: "", fill: "h-full" } },
  defaultVariants: { size: "grow" },
});

function PromptFieldRoot({
  className,
  size = "grow",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof promptFieldVariants>) {
  return (
    <div
      data-slot="prompt-field"
      data-size={size}
      className={cn(promptFieldVariants({ size }), className)}
      {...props}
    />
  );
}

function PromptFieldMark({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="prompt-field-mark"
      className={cn(
        "rounded-[calc(var(--radius)-4px)] bg-brand/12 text-brand ring-2 ring-brand/12",
        className,
      )}
      {...props}
    />
  );
}

function PromptFieldToken(props: React.ComponentProps<"span">) {
  return <span data-slot="prompt-field-token" {...props} />;
}

function PromptFieldTextarea({
  className,
  ...props
}: Omit<React.ComponentProps<typeof InputGroupMirroredTextarea>, "size">) {
  return (
    <InputGroupMirroredTextarea
      size="prompt"
      className={cn(
        "max-h-[40vh] overflow-y-auto group-data-[size=fill]/prompt-field:max-h-none group-data-[size=fill]/prompt-field:min-h-0",
        className,
      )}
      {...props}
    />
  );
}

function PromptFieldDropHint({
  title,
  detail,
}: {
  title: string;
  detail: string;
}) {
  return (
    <DropHint
      data-slot="prompt-field-drop-hint"
      tone="card"
      title={title}
      detail={detail}
    />
  );
}

export {
  PromptFieldDropHint,
  PromptFieldMark,
  PromptFieldRoot,
  PromptFieldTextarea,
  PromptFieldToken,
};
