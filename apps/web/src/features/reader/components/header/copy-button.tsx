import type { ShortcutId } from "@repo/sdk/electron-bridge";
import { Check, Copy } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuItemDescription,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import type { CopyChoice } from "~/hooks/use-document-copy";
import { hostPlatform } from "~/lib/host";
import { shortcutKeys } from "~/lib/shortcut-keys";

type CopyButtonProps = {
  choices: readonly CopyChoice[];
  copied: boolean;
  onCopy: (choice: CopyChoice) => void;
  platform?: string | null;
};

const MENU_LABEL = "Copy";

const SHORTCUT_OF: Record<CopyChoice["kind"], ShortcutId | null> = {
  contents: "copy-contents",
  path: "copy-path",
  link: null,
};

function ChoiceItem({
  choice,
  platform,
  onCopy,
}: {
  choice: CopyChoice;
  platform: string | null;
  onCopy: (choice: CopyChoice) => void;
}) {
  const { label, disabledReason } = choice;
  const Icon = choice.icon;
  const shortcut = SHORTCUT_OF[choice.kind];
  return (
    <DropdownMenuItem
      variant="choice"
      aria-disabled={disabledReason === null ? undefined : true}
      onSelect={(event) => {
        if (disabledReason !== null) {
          event.preventDefault();
          return;
        }
        onCopy(choice);
      }}
    >
      <Icon aria-hidden="true" className="mt-0.5" />
      <span className="flex min-w-0 flex-col">
        {label}
        {disabledReason === null ? null : (
          <DropdownMenuItemDescription>
            {disabledReason.text}
          </DropdownMenuItemDescription>
        )}
      </span>
      {shortcut === null || platform === null ? null : (
        <DropdownMenuShortcut className="mt-px ml-6">
          {shortcutKeys(shortcut, platform).join("")}
        </DropdownMenuShortcut>
      )}
    </DropdownMenuItem>
  );
}

export function CopyButton({
  choices,
  copied,
  onCopy,
  platform = hostPlatform,
}: CopyButtonProps) {
  if (choices.length === 0) {
    return null;
  }
  const local = choices.filter((choice) => choice.kind !== "link");
  const shared = choices.filter((choice) => choice.kind === "link");
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost-muted"
              size="icon-sm"
              aria-label={MENU_LABEL}
            >
              {copied ? (
                <Check aria-hidden="true" />
              ) : (
                <Copy aria-hidden="true" />
              )}
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>{copied ? "Copied" : MENU_LABEL}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-max max-w-72">
        {local.map((choice) => (
          <ChoiceItem
            key={choice.kind}
            choice={choice}
            platform={platform}
            onCopy={onCopy}
          />
        ))}
        {local.length > 0 && shared.length > 0 ? (
          <DropdownMenuSeparator />
        ) : null}
        {shared.map((choice) => (
          <ChoiceItem
            key={choice.kind}
            choice={choice}
            platform={platform}
            onCopy={onCopy}
          />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
