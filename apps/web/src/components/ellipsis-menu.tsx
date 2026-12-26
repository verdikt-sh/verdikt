import { Ellipsis } from "lucide-react";
import type { ReactNode, Ref } from "react";

import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { cn } from "~/lib/cn";

export function EllipsisMenu({
  label,
  triggerRef,
  wide = false,
  children,
}: {
  label: string;
  triggerRef?: Ref<HTMLButtonElement>;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              ref={triggerRef}
              variant="ghost-muted"
              size="icon-sm"
              aria-label={label}
            >
              <Ellipsis aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        className={cn("w-auto max-w-80", wide ? "min-w-68" : "min-w-56")}
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
