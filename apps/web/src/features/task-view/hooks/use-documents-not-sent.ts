import { useUnsentDocuments } from "~/api/unsent.queries";
import { useUnsentReason } from "~/hooks/use-unsent-actions";

export function useDocumentsNotSent(
  taskId: string,
): ReadonlyMap<string, string> {
  const items = useUnsentDocuments(taskId);
  const reasonOf = useUnsentReason();
  return new Map(
    items.flatMap((item) =>
      item.path === null ? [] : [[item.path, reasonOf(item)] as const],
    ),
  );
}
