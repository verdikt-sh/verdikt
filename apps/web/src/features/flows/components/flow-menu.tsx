import type { FlowDetail } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";
import { Ellipsis, SquareArrowOutUpRight, Trash2 } from "lucide-react";
import { useRef, useState } from "react";

import { useDeleteFlow } from "~/api/flow.mutations";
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
import { useOpenFlowInEditor } from "~/features/flows/hooks/use-open-flow-in-editor";
import { notifyFailure } from "~/lib/notify";

type MenuFlow = Pick<FlowDetail, "id" | "token" | "deletable">;

export const OPEN_IN_EDITOR = "Open in editor";

export function FlowMenu({ flow }: { flow: MenuFlow }) {
  const editor = useOpenFlowInEditor();
  const navigate = useNavigate();
  const remove = useDeleteFlow();
  const trigger = useRef<HTMLButtonElement>(null);
  const [asked, setAsked] = useState<{ opener: HTMLElement | null } | null>(
    null,
  );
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
              <SquareArrowOutUpRight aria-hidden="true" />
              {OPEN_IN_EDITOR}
            </DropdownMenuItem>
          )}
          {flow.deletable && (
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => {
                setAsked({ opener: trigger.current });
              }}
            >
              <Trash2 aria-hidden="true" />
              Delete
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {asked !== null && (
        <ConfirmDialog
          title={`Delete ${flow.token}?`}
          description="Its file and the scripts only it runs are deleted. The conversation that wrote it is archived. This can't be undone."
          confirmLabel="Delete"
          focus={{ opener: asked.opener, moveOn: () => undefined }}
          onClose={() => {
            setAsked(null);
          }}
          onConfirm={() => {
            remove.mutate(
              { id: flow.id },
              {
                onError: (error) => {
                  notifyFailure(error, "FLOW.NOT_DELETED");
                },
              },
            );
            void navigate({ to: "/flows" });
          }}
        />
      )}
    </>
  );
}
