import { useEffect, useState } from "react";

import { typingReady } from "~/lib/host";

function heldTyping() {
  let holding = false;
  return {
    hold(): void {
      holding = true;
    },
    release(): void {
      if (!holding) return;
      holding = false;
      typingReady();
    },
  };
}

export function useHeldTyping() {
  const [held] = useState(heldTyping);
  useEffect(
    () => () => {
      held.release();
    },
    [held],
  );
  return held;
}
