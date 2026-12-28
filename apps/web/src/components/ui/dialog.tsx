import { cva, type VariantProps } from "class-variance-authority";
import { XIcon } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import * as React from "react";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/cn";
import { withTextRole } from "~/lib/text-role";

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />;
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

const dialogOverlayVariants = cva(
  "fixed inset-0 isolate z-50 duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
  {
    variants: {
      veil: {
        standard: "bg-overlay supports-backdrop-filter:backdrop-blur-xs",
        strong: "bg-overlay-strong",
      },
    },
    defaultVariants: { veil: "standard" },
  },
);

type DialogVeil = NonNullable<
  VariantProps<typeof dialogOverlayVariants>["veil"]
>;

const VEILS: Readonly<Record<DialogSize, DialogVeil>> = {
  default: "standard",
  script: "standard",
  canvas: "strong",
  code: "standard",
};

function DialogOverlay({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay> & {
  size?: DialogSize;
}) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      data-size={size}
      className={cn(dialogOverlayVariants({ veil: VEILS[size] }), className)}
      {...props}
    />
  );
}

type DialogLayout = "padded" | "flush";

const DialogLayoutContext = React.createContext<DialogLayout>("padded");

const dialogContentVariants = cva(
  "fixed top-1/2 left-1/2 z-50 w-full max-w-[calc(100%-2rem)] -translate-1/2 rounded-xl bg-popover text-sm text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
  {
    variants: {
      layout: {
        padded: "gap-4 p-4",
        flush: "gap-0 p-0",
      },
      size: {
        default: "grid sm:max-w-sm",
        script:
          "flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[600px]",
        canvas:
          "inset-6 flex w-auto max-w-none translate-none flex-col gap-0 overflow-hidden bg-background p-0 shadow-2xl sm:inset-10",
        code: "flex h-[80dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(1100px,calc(100%-4rem))]",
      },
    },
    defaultVariants: { layout: "padded", size: "default" },
  },
);

const dialogHeaderVariants = cva("flex flex-col", {
  variants: {
    layout: {
      padded: "gap-2",
      flush: "px-5 py-4",
    },
  },
  defaultVariants: { layout: "padded" },
});

const dialogBodyVariants = cva("min-w-0", {
  variants: {
    layout: {
      padded: "",
      flush: "px-5",
    },
  },
  defaultVariants: { layout: "padded" },
});

const dialogFooterVariants = cva("flex border-t", {
  variants: {
    layout: {
      padded:
        "-mx-4 -mb-4 flex-col-reverse gap-2 rounded-b-xl bg-muted/50 p-4 sm:flex-row sm:justify-end",
      flush: "mt-4 flex-row items-center justify-end gap-2 px-5 py-3",
    },
  },
  defaultVariants: { layout: "padded" },
});

const dialogTitleVariants = cva("font-heading", {
  variants: {
    scale: {
      default: "text-base leading-none font-medium",
      dialog: "wrap-anywhere",
      script: "leading-5.5",
      canvas: "min-w-0 truncate",
    },
  },
  defaultVariants: { scale: "default" },
});

const dialogDescriptionVariants = cva(
  "*:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
  {
    variants: {
      scale: {
        default: "text-sm text-muted-foreground",
        dialog: "mt-1 wrap-anywhere",
        script: "mt-1",
        canvas: "",
      },
    },
    defaultVariants: { scale: "default" },
  },
);

type DialogTextVariant = NonNullable<
  VariantProps<typeof dialogTitleVariants>["scale"]
>;

type DialogScale = Exclude<DialogTextVariant, "script" | "canvas">;

type DialogSize = "default" | "script" | "canvas" | "code";

const TITLE_ROLES: Partial<Record<DialogTextVariant, string>> = {
  dialog: "text-dialog-title",
  script: "text-title",
  canvas: "text-item-title",
};

const DESCRIPTION_ROLES: Partial<Record<DialogTextVariant, string>> = {
  dialog: "text-dialog-body-muted",
  script: "text-body-muted",
  canvas: "text-body-muted",
};

function textVariant(scale: DialogScale, size: DialogSize): DialogTextVariant {
  if (size === "default") return scale;
  return size === "code" ? "script" : size;
}

const OVER_A_DIALOG = "[data-sonner-toaster], [data-slot=popover-content]";

function DialogContent({
  className,
  children,
  showCloseButton = true,
  layout = "padded",
  size = "default",
  initialFocus,
  returnFocusTo,
  onOpenAutoFocus,
  onCloseAutoFocus,
  onInteractOutside,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean;
  layout?: DialogLayout;
  size?: DialogSize;
  initialFocus?: React.RefObject<HTMLElement | null>;
  returnFocusTo?: HTMLElement | null;
}) {
  return (
    <DialogPortal>
      <DialogOverlay size={size} />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        data-size={size}
        className={cn(dialogContentVariants({ layout, size }), className)}
        onInteractOutside={(event) => {
          onInteractOutside?.(event);
          if (
            event.target instanceof Element &&
            event.target.closest(OVER_A_DIALOG) !== null
          ) {
            event.preventDefault();
          }
        }}
        onOpenAutoFocus={(event) => {
          onOpenAutoFocus?.(event);
          const target = initialFocus?.current;
          if (
            !event.defaultPrevented &&
            target !== undefined &&
            target !== null
          ) {
            event.preventDefault();
            target.focus({ focusVisible: true });
          }
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          if (
            !event.defaultPrevented &&
            returnFocusTo !== undefined &&
            returnFocusTo !== null &&
            returnFocusTo.isConnected
          ) {
            event.preventDefault();
            returnFocusTo.focus();
          }
        }}
        {...props}
      >
        <DialogLayoutContext value={layout}>{children}</DialogLayoutContext>
        {showCloseButton && (
          <DialogPrimitive.Close data-slot="dialog-close" asChild>
            <Button
              variant="ghost"
              className="absolute top-2 right-2"
              size="icon-sm"
            >
              <XIcon />
              <span className="sr-only">Close</span>
            </Button>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  );
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  const layout = React.use(DialogLayoutContext);
  return (
    <div
      data-slot="dialog-header"
      className={cn(dialogHeaderVariants({ layout }), className)}
      {...props}
    />
  );
}

function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  const layout = React.use(DialogLayoutContext);
  return (
    <div
      data-slot="dialog-body"
      className={cn(dialogBodyVariants({ layout }), className)}
      {...props}
    />
  );
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean;
}) {
  const layout = React.use(DialogLayoutContext);
  return (
    <div
      data-slot="dialog-footer"
      className={cn(dialogFooterVariants({ layout }), className)}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">Close</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  );
}

function DialogTitle({
  className,
  scale = "default",
  size = "default",
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title> & {
  scale?: DialogScale;
  size?: DialogSize;
}) {
  const variant = textVariant(scale, size);
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      data-size={size}
      className={withTextRole(
        TITLE_ROLES[variant],
        dialogTitleVariants({ scale: variant }),
        className,
      )}
      {...props}
    />
  );
}

function DialogDescription({
  className,
  scale = "default",
  size = "default",
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description> & {
  scale?: DialogScale;
  size?: DialogSize;
}) {
  const variant = textVariant(scale, size);
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      data-size={size}
      className={withTextRole(
        DESCRIPTION_ROLES[variant],
        dialogDescriptionVariants({ scale: variant }),
        className,
      )}
      {...props}
    />
  );
}

export {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
};
