import { useBringMovedBack } from "~/api/only-on-server.mutations";
import { type MovedAsked, useMoved } from "~/api/only-on-server.queries";
import { notifyNotBack } from "~/lib/brought-back";
import { notifyFailure } from "~/lib/notify";
import type { OnlyOnServer } from "~/lib/only-on-server";

export function useServerOnly(asked: MovedAsked): OnlyOnServer | null {
  const moved = useMoved(asked);
  const { mutate, isPending } = useBringMovedBack();
  return moved.length === 0
    ? null
    : {
        count: moved.length,
        bytes: moved.reduce((sum, { bytes }) => sum + bytes, 0),
        isComingBack: isPending,
        bringBack: () => {
          mutate(moved, {
            onSuccess: notifyNotBack,
            onError: (error) => {
              notifyFailure(error, "UNEXPECTED");
            },
          });
        },
      };
}
