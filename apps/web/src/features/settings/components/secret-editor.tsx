import type { KeptSecret, SecretOverview } from "@repo/sdk";

import { useSetSecret } from "~/api/secret.mutations";
import { SecretDialog } from "~/features/settings/components/secret-dialog";
import { SECRET_KEEPING } from "~/features/settings/lib/secret-keeping";
import { notifyFailure } from "~/lib/notify";

export function SecretEditor({
  list,
  replacing,
  asked = null,
  opener,
  onClose,
}: {
  list: SecretOverview;
  replacing: KeptSecret | null;
  asked?: string | null;
  opener: HTMLElement | null;
  onClose: () => void;
}) {
  const save = useSetSecret();
  if (list.place === null) {
    return null;
  }
  return (
    <SecretDialog
      replacing={replacing}
      asked={asked}
      flows={list.flows}
      tools={list.tools}
      keptWhere={SECRET_KEEPING[list.place].kept}
      shortest={list.shortest}
      opener={opener}
      pending={save.isPending}
      onSave={(input) =>
        save.mutateAsync(input).catch((error: unknown) => {
          notifyFailure(error, "UNEXPECTED");
          throw error;
        })
      }
      onClose={onClose}
    />
  );
}
