import type { OpenInItem } from "@repo/sdk";
import type { ShortcutId } from "@repo/sdk/electron-bridge";
import { Link } from "@tanstack/react-router";
import { ChevronDown, Settings2, SquareArrowOutUpRight } from "lucide-react";
import { useRef } from "react";

import { useKeymap } from "~/components/app-shell/keymap-provider";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { hostPlatform } from "~/lib/host";
import { openInIcon } from "~/lib/open-in-icon";
import type { OpenInMenu } from "~/lib/open-in-menu";
import { shortcutText } from "~/lib/shortcut-keys";

type OpenInButtonProps = {
  items: readonly OpenInItem[];
  menu: OpenInMenu;
  onOpen: (item: OpenInItem) => void;
  platform?: string | null;
};

function isOnTrigger(event: Event, trigger: HTMLElement | null): boolean {
  return (
    event.target instanceof Node && trigger?.contains(event.target) === true
  );
}

function shortcutOf(item: OpenInItem, menu: OpenInMenu): ShortcutId | null {
  if (item.id === menu.editorShortcutId) {
    return "open-in-editor";
  }
  return item.id === menu.finderShortcutId ? "open-in-finder" : null;
}

export function OpenInButton({
  items,
  menu,
  onOpen,
  platform = hostPlatform,
}: OpenInButtonProps) {
  const first = items.at(0) ?? null;
  const keymap = useKeymap(platform);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button ref={trigger} variant="ghost-muted" size="sm">
              <SquareArrowOutUpRight aria-hidden="true" />
              <span className="max-md:sr-only @max-lg/header:sr-only">
                Open in
              </span>
              <ChevronDown
                aria-hidden="true"
                className="max-md:hidden @max-lg/header:hidden"
              />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>
          <span>{first === null ? "Open in" : `Open in ${first.name}`}</span>
          {first === null ? null : (
            <ShortcutHint id="open-in-editor" platform={platform} />
          )}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        className="w-56"
        onInteractOutside={(event) => {
          if (isOnTrigger(event, trigger.current)) {
            event.preventDefault();
          }
        }}
      >
        {items.map((item) => {
          const shortcut = shortcutOf(item, menu);
          const Icon = openInIcon(item.kind);
          return (
            <DropdownMenuItem
              key={item.id}
              onSelect={() => {
                onOpen(item);
              }}
            >
              <Icon aria-hidden="true" />
              {item.name}
              {shortcut === null ? null : (
                <DropdownMenuShortcut>
                  {shortcutText(shortcut, keymap)}
                </DropdownMenuShortcut>
              )}
            </DropdownMenuItem>
          );
        })}
        {items.length > 0 ? <DropdownMenuSeparator /> : null}
        <DropdownMenuItem asChild variant="muted">
          <Link to="/settings/open-in">
            <Settings2 aria-hidden="true" />
            Edit this list…
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
