import { useEffect, useEffectEvent } from "react";

import { offerToOpenFiles } from "~/lib/files-opener";

export function useFilesOpener(open: () => void): void {
  const fire = useEffectEvent(open);
  useEffect(
    () =>
      offerToOpenFiles(() => {
        fire();
      }),
    [],
  );
}
