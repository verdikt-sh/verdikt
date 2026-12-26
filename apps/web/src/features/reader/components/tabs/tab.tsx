import type { DocumentKind } from "@repo/sdk";
import { variantPathOf } from "@repo/sdk/variant-path";
import { FileDiff } from "lucide-react";

import type { OfferedVariant } from "~/api/variant.queries";
import { TabLink } from "~/components/app-shell/tab-link";
import { ShortcutHint } from "~/components/shortcut-hint";
import { FileKindIcon } from "~/components/ui/document-thumbnail";
import {
  TabStripClose,
  TabStripTab,
  TabStripTrigger,
} from "~/components/ui/tab-strip";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { UnreadDot } from "~/components/unread-dot";
import { VariantDot } from "~/components/variant-dot";
import { TabMenu } from "~/features/reader/components/tabs/tab-menu";
import { fileName } from "~/features/reader/lib/file-path";
import { stepVariantsOf } from "~/features/reader/lib/variant-path";
import { iconKindOf } from "~/lib/icon-kind";

export type TabGestures = {
  onClose: (path: string) => void;
  onOpenFullPage: (path: string) => void;
};

type TabProps = TabGestures & {
  path: string;
  kind: DocumentKind | null;
  variants: readonly OfferedVariant[];
  shown: boolean;
  lifted: boolean;
  unread: boolean;
  onPointerDown: (event: React.PointerEvent) => void;
};

function titleOf({
  path,
  kind,
  variants,
}: Pick<TabProps, "path" | "kind" | "variants">): {
  name: string;
  mark: React.ReactNode;
  hint: string;
} {
  const place = variantPathOf(path);
  if (place?.file === null) {
    return {
      name: "Changes",
      mark: <FileDiff aria-hidden="true" />,
      hint: place.step,
    };
  }
  const variant = stepVariantsOf(path, variants).find(
    (one) => one.slug === place?.slug,
  );
  return {
    name:
      place === null
        ? fileName(path)
        : `${fileName(place.file)} · ${variant?.label ?? place.slug}`,
    mark:
      variant === undefined ? (
        <FileKindIcon kind={kind ?? iconKindOf(path)} tone="current" />
      ) : (
        <VariantDot colour={variant.colour} />
      ),
    hint: path,
  };
}

export function Tab({
  path,
  kind,
  variants,
  shown,
  lifted,
  unread,
  onPointerDown,
  onClose,
  onOpenFullPage,
}: TabProps) {
  const { name, mark, hint } = titleOf({ path, kind, variants });
  return (
    <TabMenu
      onOpenFullPage={() => {
        onOpenFullPage(path);
      }}
      onClose={() => {
        onClose(path);
      }}
    >
      <TabStripTab shown={shown} lifted={lifted}>
        <Tooltip>
          <TooltipTrigger asChild>
            <TabStripTrigger asChild aria-selected={shown}>
              <TabLink
                path={path}
                draggable={false}
                aria-keyshortcuts="Delete"
                onPointerDown={onPointerDown}
                onKeyDown={(event) => {
                  if (event.key === "Delete") {
                    event.preventDefault();
                    onClose(path);
                  }
                }}
                onAuxClick={(event) => {
                  if (event.button === 1) {
                    event.preventDefault();
                    onClose(path);
                  }
                }}
              >
                {mark}
                <span className="truncate">{name}</span>
              </TabLink>
            </TabStripTrigger>
          </TooltipTrigger>
          <TooltipContent>{hint}</TooltipContent>
        </Tooltip>
        <span className="relative flex shrink-0 items-center justify-center">
          {unread && (
            <UnreadDot
              role="img"
              aria-label="Unread comments"
              className="pointer-events-none absolute group-hover/tab:opacity-0"
            />
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <TabStripClose
                shown={shown && !unread}
                aria-label={`Close ${name}`}
                onClick={() => {
                  onClose(path);
                }}
              />
            </TooltipTrigger>
            <TooltipContent>
              <span>Close tab</span>
              {shown && <ShortcutHint id="close-tab" />}
            </TooltipContent>
          </Tooltip>
        </span>
      </TabStripTab>
    </TabMenu>
  );
}
