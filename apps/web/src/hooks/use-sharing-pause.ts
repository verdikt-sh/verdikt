import { useCurrentConnection } from "~/hooks/use-current-connection";
import { type SharingPause, sharingPauseOf } from "~/lib/sharing-pause";

export function useSharingPause(): SharingPause | null {
  return sharingPauseOf(useCurrentConnection().connection);
}
