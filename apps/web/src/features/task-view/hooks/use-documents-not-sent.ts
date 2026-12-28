import { useUnsentDocuments } from "~/api/unsent.queries";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useUnsentReason } from "~/hooks/use-unsent-actions";

export function useDocumentsNotSent(
  taskId: string,
): ReadonlyMap<string, string> {
  const items = useUnsentDocuments(taskId);
  const reasonOf = useUnsentReason(useCurrentConnection().connection);
  return new Map(
    items.flatMap((item) =>
      item.path === null ? [] : [[item.path, reasonOf(item)] as const],
    ),
  );
}
