import {
  useMoveStatuses,
  usePendingRemovals,
  useStorageOverview,
} from "~/features/settings/api/device-storage.queries";
import { ListState } from "~/features/settings/components/list-state";
import { useReadFailure } from "~/features/settings/hooks/use-read-failure";
import { MESSAGES } from "~/lib/messages";

function NotReadLine({
  text,
  isRetrying,
  onRetry,
}: {
  text: string;
  isRetrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="mb-6 border-y">
      <ListState text={text} failed retrying={isRetrying} onRetry={onRetry} />
    </div>
  );
}

export function NotRead() {
  const overview = useStorageOverview();
  const moves = useMoveStatuses();
  const removals = usePendingRemovals();
  const overviewFailure = useReadFailure(overview);
  const movesFailure = useReadFailure(moves);
  const removalsFailure = useReadFailure(removals);
  return (
    <>
      {overviewFailure === null ? null : (
        <NotReadLine
          text={MESSAGES["DEVICE_STORAGE.SIZES_NOT_LOADED"].text}
          isRetrying={overview.isFetching}
          onRetry={() => {
            void overview.refetch();
          }}
        />
      )}
      {movesFailure === null && removalsFailure === null ? null : (
        <NotReadLine
          text={MESSAGES["DEVICE_STORAGE.PLANNED_NOT_LOADED"].text}
          isRetrying={moves.isFetching || removals.isFetching}
          onRetry={() => {
            void moves.refetch();
            void removals.refetch();
          }}
        />
      )}
    </>
  );
}
