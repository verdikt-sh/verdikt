import type { FlowDetail, ListedLocalFile } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";
import { Ellipsis } from "lucide-react";
import { useRef, useState } from "react";

import { useDeleteFlow } from "~/api/flow.mutations";
import { useFlowDeletion } from "~/api/flow.queries";
import { ConfirmDialog } from "~/components/confirm-dialog";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import {
  FileList,
  notifyKept,
} from "~/features/flows/components/discard-files-dialog";
import { useOpenFlowInEditor } from "~/features/flows/hooks/use-open-flow-in-editor";
import { notifyFailure } from "~/lib/notify";

type MenuFlow = Pick<FlowDetail, "id" | "token" | "deletable">;

type Asked = { opener: HTMLElement | null; files: ListedLocalFile[] };

export const OPEN_IN_EDITOR = "Open in editor";

export function FlowMenu({ flow }: { flow: MenuFlow }) {
  const editor = useOpenFlowInEditor();
  const navigate = useNavigate();
  const remove = useDeleteFlow();
  const trigger = useRef<HTMLButtonElement>(null);
  const deletion = useFlowDeletion(flow);
  const [asked, setAsked] = useState<Asked | null>(null);
  if (editor === null && !flow.deletable) {
    return null;
  }
  return (
    <>
      <DropdownMenu modal={false}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                ref={trigger}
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
          {editor !== null && (
            <DropdownMenuItem
              onSelect={() => {
                editor.open(flow.id);
              }}
            >
              {OPEN_IN_EDITOR}
            </DropdownMenuItem>
          )}
          {flow.deletable && (
            <DropdownMenuItem
              disabled={deletion === null}
              onSelect={() => {
                setAsked({ opener: trigger.current, files: deletion ?? [] });
              }}
            >
              Delete this flow…
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {asked !== null && (
        <ConfirmDialog
          title={`Delete ${flow.token}?`}
          description={
            asked.files.length > 1
              ? "Its file and the scripts only it runs are deleted. The conversation that wrote it is archived. This can't be undone."
              : "Only its file is deleted: a script it runs stays. The conversation that wrote it is archived. This can't be undone."
          }
          confirmLabel="Delete"
          focus={{ opener: asked.opener, moveOn: () => undefined }}
          onClose={() => {
            setAsked(null);
          }}
          onConfirm={() => {
            remove.mutate(
              { id: flow.id, files: asked.files },
              {
                onSuccess: notifyKept,
                onError: (error) => {
                  notifyFailure(error, "FLOW.NOT_DELETED");
                },
              },
            );
            void navigate({ to: "/flows" });
          }}
        >
          <FileList label="Files Delete touches" files={asked.files} />
        </ConfirmDialog>
      )}
    </>
  );
}
