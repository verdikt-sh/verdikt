import { useEffect } from "react";

import { useHostConnectionStatus } from "~/hooks/use-host-connection-status";
import { useWindowFocus } from "~/hooks/use-window-focus";
import { orpc } from "~/lib/host";

async function measure(): Promise<void> {
  try {
    await orpc.deviceStorage.measure.call();
  } catch (error) {
    console.error("Verdikt could not measure the storage.", error);
  }
}

export function useStorageMeasure(): void {
  const connection = useHostConnectionStatus();
  useEffect(() => {
    if (connection === "connected") {
      void measure();
    }
  }, [connection]);
  useWindowFocus(() => {
    if (connection === "connected") {
      void measure();
    }
  });
}
