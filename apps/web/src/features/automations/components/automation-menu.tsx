import type { Automation } from "@repo/sdk";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";

import {
  useRemoveAutomation,
  useTurnAutomation,
} from "~/api/automation.mutations";
import { ConfirmDialog } from "~/components/confirm-dialog";
import { EllipsisMenu } from "~/components/ellipsis-menu";
import {
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "~/components/ui/dropdown-menu";
import { notifyFailure } from "~/lib/notify";

type AutomationMenuProps = {
  automation: Automation;
  edit: "always" | "narrow";
};

export function AutomationMenu({ automation, edit }: AutomationMenuProps) {
  const { id, name, enabled, pause } = automation;
  const navigate = useNavigate();
  const remove = useRemoveAutomation();
  const turn = useTurnAutomation();
  const trigger = useRef<HTMLButtonElement>(null);
  const [asked, setAsked] = useState<HTMLButtonElement | null>(null);
  const turnsOff = enabled && pause !== null;
  const values = { name };
  return (
    <>
      <EllipsisMenu label="More" triggerRef={trigger}>
        <DropdownMenuItem
          className={edit === "narrow" ? "md:hidden" : undefined}
          onSelect={() => {
            void navigate({
              to: "/automations/$automationId/edit",
              params: { automationId: id },
            });
          }}
        >
          Edit
        </DropdownMenuItem>
        {turnsOff && (
          <DropdownMenuItem
            onSelect={() => {
              turn.mutate(
                { id, enabled: false },
                {
                  onError: (error) => {
                    notifyFailure(error, {
                      code: "AUTOMATION.NOT_TURNED_OFF",
                      values,
                    });
                  },
                },
              );
            }}
          >
            Turn off
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator
          className={edit === "narrow" && !turnsOff ? "md:hidden" : undefined}
        />
        <DropdownMenuItem
          onSelect={() => {
            setAsked(trigger.current);
          }}
        >
          Delete this automation…
        </DropdownMenuItem>
      </EllipsisMenu>
      {asked !== null && (
        <ConfirmDialog
          title={`Delete ${name}?`}
          description="It stops running. The tasks it started stay. This can't be undone."
          confirmLabel="Delete"
          focus={{ opener: asked, moveOn: () => undefined }}
          onClose={() => {
            setAsked(null);
          }}
          onConfirm={() => {
            remove.mutateAsync({ id }).catch((error: unknown) => {
              notifyFailure(error, { code: "AUTOMATION.NOT_DELETED", values });
            });
            void navigate({ to: "/automations" });
          }}
        />
      )}
    </>
  );
}
