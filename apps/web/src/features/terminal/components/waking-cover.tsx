import { useLayoutEffect } from "react";

import { useLastSessionScreen } from "~/api/session-screen.queries";
import { WakingBar } from "~/components/waking-bar";
import { KeptScreen } from "~/features/terminal/components/kept-screen";
import { TERMINAL_SURFACES } from "~/features/terminal/lib/terminal-surface";
import {
  hasLast,
  lastPlaceOf,
  setLastAside,
} from "~/features/terminal/lib/xterm-keep";
import { cn } from "~/lib/cn";

type WakingCoverProps = { place: string; terminalId: string };

export function WakingCover({ place, terminalId }: WakingCoverProps) {
  const lastScreen = useLastSessionScreen(place, {
    enabled: !hasLast({ place, terminalId }),
  });
  useLayoutEffect(() => {
    setLastAside({ place, terminalId });
  }, [place, terminalId]);
  return (
    <div
      className={cn(
        "absolute inset-0 flex flex-col",
        TERMINAL_SURFACES.page.ground,
      )}
    >
      <KeptScreen place={lastPlaceOf(place)} lastScreen={lastScreen} />
      <WakingBar />
    </div>
  );
}
