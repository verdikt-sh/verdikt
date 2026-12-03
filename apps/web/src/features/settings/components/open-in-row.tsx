import type { OpenInAppItem, OpenInItem } from "@repo/sdk";
import type { ShortcutId } from "@repo/sdk/electron-bridge";
import {
  AppWindow,
  Eye,
  EyeOff,
  FolderOpen,
  GripVertical,
  Pencil,
  SquareTerminal,
  Trash,
} from "lucide-react";

import { ShortcutHint } from "~/components/shortcut-hint";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import type { ReorderHandleProps } from "~/features/settings/hooks/use-reorder";

type OpenInRowProps = {
  item: OpenInItem;
  shortcut: ShortcutId | null;
  isDefaultEditor: boolean;
  detected: boolean;
  platform: string | null;
  dragging: boolean;
  handle: ReorderHandleProps;
  onToggleHidden: () => void;
  onEdit: () => void;
  onRemove: () => void;
};

type IconButtonProps = {
  label: string;
  tooltip: string;
  children: React.ReactNode;
} & Omit<React.ComponentProps<typeof Button>, "children">;

const ICONS = {
  editor: AppWindow,
  finder: FolderOpen,
  terminal: SquareTerminal,
  command: SquareTerminal,
} as const;

function IconButton({ label, tooltip, children, ...props }: IconButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost-muted"
          size="icon-xs"
          aria-label={label}
          {...props}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  );
}

function appDetail(item: OpenInAppItem, detected: boolean): string {
  if (!detected) {
    return item.hidden ? "Not in the menu" : "";
  }
  return item.hidden ? "Detected, not in the menu" : "Detected on this device";
}

function Detail({ item, detected }: { item: OpenInItem; detected: boolean }) {
  if (item.kind === "command") {
    return (
      <code
        title={item.command}
        className="min-w-0 flex-1 truncate font-mono text-detail-muted"
      >
        {item.command}
      </code>
    );
  }
  return (
    <span className="min-w-0 flex-1 truncate text-note-muted">
      {appDetail(item, detected)}
    </span>
  );
}

function Actions({
  item,
  onToggleHidden,
  onEdit,
  onRemove,
}: Pick<OpenInRowProps, "item" | "onToggleHidden" | "onEdit" | "onRemove">) {
  if (item.kind === "command") {
    return (
      <span className="flex shrink-0 items-center">
        <IconButton
          label={`Edit ${item.name}`}
          tooltip="Edit"
          data-edit-for={item.id}
          onClick={onEdit}
        >
          <Pencil aria-hidden="true" />
        </IconButton>
        <IconButton
          label={`Remove ${item.name}`}
          tooltip="Remove"
          onClick={onRemove}
        >
          <Trash aria-hidden="true" />
        </IconButton>
      </span>
    );
  }
  return (
    <IconButton
      label={`Show ${item.name} in the menu`}
      tooltip={item.hidden ? "Show in the menu" : "Hide from the menu"}
      aria-pressed={!item.hidden}
      onClick={onToggleHidden}
    >
      {item.hidden ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
    </IconButton>
  );
}

export function OpenInRow({
  item,
  shortcut,
  isDefaultEditor,
  detected,
  platform,
  dragging,
  handle,
  onToggleHidden,
  onEdit,
  onRemove,
}: OpenInRowProps) {
  const Icon = ICONS[item.kind];
  const hidden = item.kind !== "command" && item.hidden;
  return (
    <li
      data-reorder-row=""
      data-dragging={dragging}
      className="flex h-11 items-center gap-2.5 pr-3 pl-1.5 text-body data-[dragging=true]:bg-accent/70"
    >
      <Button
        variant="grip"
        size="grip"
        aria-label={`Move ${item.name}`}
        title="Drag to reorder, or use the arrow keys"
        data-dragging={dragging}
        {...handle}
      >
        <GripVertical aria-hidden="true" />
      </Button>
      <span
        data-hidden={hidden}
        className="shrink-0 text-muted-foreground data-[hidden=true]:opacity-50 [&_svg]:size-4"
      >
        <Icon aria-hidden="true" />
      </span>
      <span
        data-hidden={hidden}
        className="shrink-0 font-medium data-[hidden=true]:text-muted-foreground"
      >
        {item.name}
      </span>
      <Detail item={item} detected={detected} />
      {isDefaultEditor && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant="hint">Default editor</Badge>
          </TooltipTrigger>
          <TooltipContent>Files Verdikt cannot show open here</TooltipContent>
        </Tooltip>
      )}
      {shortcut !== null && (
        <ShortcutHint id={shortcut} platform={platform} className="shrink-0" />
      )}
      <Actions
        item={item}
        onToggleHidden={onToggleHidden}
        onEdit={onEdit}
        onRemove={onRemove}
      />
    </li>
  );
}
