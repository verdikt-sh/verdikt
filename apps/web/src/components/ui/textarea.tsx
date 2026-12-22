import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { withTextRole } from "~/lib/text-role";

const TEXTAREA_TEXT = {
  default: "text-base md:text-sm",
  prompt: "",
  body: "",
  code: "font-mono break-all",
} as const;

const textareaVariants = cva(
  "flex field-sizing-content w-full rounded-lg border border-input bg-transparent px-2.5 outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
  {
    variants: {
      text: {
        default: TEXTAREA_TEXT.default,
        prompt: TEXTAREA_TEXT.prompt,
        body: TEXTAREA_TEXT.body,
        code: `max-h-60 ${TEXTAREA_TEXT.code}`,
      },
      size: {
        default: "min-h-16 py-2",
        line: "max-h-80 min-h-8 py-1",
      },
    },
    defaultVariants: {
      text: "default",
      size: "default",
    },
  },
);

type TextareaText = NonNullable<VariantProps<typeof textareaVariants>["text"]>;

const TEXTAREA_TEXT_ROLES: Partial<Record<TextareaText, string>> = {
  prompt: "text-prompt",
  body: "text-body",
  code: "text-command",
};

function textareaText(text: TextareaText): string {
  return withTextRole(TEXTAREA_TEXT_ROLES[text], TEXTAREA_TEXT[text]);
}

function Textarea({
  className,
  text = "default",
  size,
  ...props
}: React.ComponentProps<"textarea"> & VariantProps<typeof textareaVariants>) {
  return (
    <textarea
      data-slot="textarea"
      className={withTextRole(
        TEXTAREA_TEXT_ROLES[text ?? "default"],
        textareaVariants({ text, size }),
        className,
      )}
      {...props}
    />
  );
}

export { Textarea, textareaText };
