import type { LucideIcon } from "lucide-react";
import { Popover as PopoverPrimitive } from "radix-ui";
import * as React from "react";

import { Button } from "~/components/ui/button";
import { Separator } from "~/components/ui/separator";

type BubbleAnchor = {
  rect: () => DOMRect;
  context: Element;
};

type SelectionBubbleProps = {
  anchor: BubbleAnchor | null;
  children: React.ReactNode;
};

type SelectionBubbleActionProps = {
  icon: LucideIcon;
  onPress: () => void;
  children: React.ReactNode;
};

type VirtualAnchor = {
  getBoundingClientRect: () => DOMRect;
  contextElement: Element;
};

function SelectionBubble({ anchor, children }: SelectionBubbleProps) {
  const virtualRef = React.useRef<VirtualAnchor | null>(null);

  React.useLayoutEffect(() => {
    virtualRef.current =
      anchor === null
        ? null
        : {
            getBoundingClientRect: anchor.rect,
            contextElement: anchor.context,
          };
  }, [anchor]);

  if (anchor === null) return null;
  return (
    <PopoverPrimitive.Root open>
      <PopoverPrimitive.Anchor virtualRef={virtualRef} />
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          data-slot="selection-bubble"
          side="top"
          sideOffset={6}
          collisionPadding={8}
          hideWhenDetached
          onOpenAutoFocus={(event) => {
            event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
          }}
          className="z-50"
        >
          <div
            role="group"
            className="flex items-center rounded-lg bg-foreground text-background shadow-lg"
          >
            {children}
          </div>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

function SelectionBubbleAction({
  icon: Icon,
  onPress,
  children,
}: SelectionBubbleActionProps) {
  return (
    <Button
      variant="ghost"
      className="rounded-none text-background first:rounded-l-lg last:rounded-r-lg hover:bg-background/15 hover:text-background dark:hover:bg-background/15"
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={onPress}
    >
      <Icon data-icon="inline-start" />
      {children}
    </Button>
  );
}

function SelectionBubbleSeparator() {
  return (
    <Separator orientation="vertical" className="my-1.5 bg-background/20" />
  );
}

export {
  type BubbleAnchor,
  SelectionBubble,
  SelectionBubbleAction,
  SelectionBubbleSeparator,
};
