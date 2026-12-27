import { useNavigate } from "@tanstack/react-router";
import { Ellipsis } from "lucide-react";
import { useState } from "react";

import { useToolUse } from "~/api/tool-uses.queries";
import { useRemoveTool } from "~/api/tool.mutations";
import { ConfirmDialog } from "~/components/confirm-dialog";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { TOOL_COPIES, useCopyTool } from "~/features/tools/hooks/use-copy-tool";
import { useToolFile } from "~/features/tools/hooks/use-tool-file";
import { notify, notifyFailure } from "~/lib/notify";
import { toolDeletionText } from "~/lib/tool-deletion";
import type { ListedTool } from "~/lib/tool-ref";

export function ToolMenu({ listed }: { listed: ListedTool }) {
  const { tool, repoId } = listed;
  const navigate = useNavigate();
  const copy = useCopyTool(tool);
  const file = useToolFile(listed);
  const remove = useRemoveTool();
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null);
  const [asked, setAsked] = useState(false);
  const [opened, setOpened] = useState(false);
  const use = useToolUse(
    { repoId, name: tool.name },
    { enabled: opened || asked },
  );
  const removeTool = async (): Promise<void> => {
    await navigate({ to: "/flows/tools" });
    try {
      await remove.mutateAsync({ repoId, name: tool.name, file: tool.file });
      notify("TOOL.DELETED", { path: tool.file });
    } catch (error) {
      notifyFailure(error, "TOOL.NOT_DELETED");
    }
  };
  return (
    <>
      <DropdownMenu modal={false} onOpenChange={setOpened}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                ref={setTrigger}
                variant="ghost-muted"
                size="icon-sm"
                aria-label="More actions"
              >
                <Ellipsis aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>More actions</TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-48">
          {TOOL_COPIES.map(({ what, label }) => (
            <DropdownMenuItem
              key={what}
              onSelect={() => {
                copy(what);
              }}
            >
              {label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuItem onSelect={file.show}>
            Show in {file.fileManager}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() => {
              setAsked(true);
            }}
          >
            Delete this tool…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {asked && (
        <ConfirmDialog
          title={`Delete ${tool.name}?`}
          description={toolDeletionText(tool.file, use)}
          confirmLabel="Delete"
          focus={{ opener: trigger, moveOn: () => undefined }}
          onClose={() => {
            setAsked(false);
          }}
          onConfirm={() => {
            void removeTool();
          }}
        />
      )}
    </>
  );
}
