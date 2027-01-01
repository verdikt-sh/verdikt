import { DisconnectDialog } from "~/components/disconnect-dialog";
import { useServerOnly } from "~/hooks/use-server-only";

type DisconnectQuestionProps = {
  orgId: string;
  organisation: string;
  notSent?: number;
  isReachable: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (leavesBehind: boolean) => void;
};

export function DisconnectQuestion({
  orgId,
  onConfirm,
  ...asked
}: DisconnectQuestionProps) {
  const onlyOnServer = useServerOnly({ orgId, taskId: null, enabled: true });
  return (
    <DisconnectDialog
      {...asked}
      onlyOnServer={onlyOnServer}
      onConfirm={() => {
        onConfirm(onlyOnServer !== null);
      }}
    />
  );
}
