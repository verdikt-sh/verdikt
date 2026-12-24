import { useEffect, useState } from "react";

const SYNCING_SHOWN_AT_LEAST_MS = 400;

export function useShownSyncing(syncing: boolean): boolean {
  const [previous, setPrevious] = useState(syncing);
  const [showing, setShowing] = useState(syncing ? 1 : 0);
  const [shownLongEnough, setShownLongEnough] = useState(0);
  const minimumOver = shownLongEnough === showing;

  if (previous !== syncing) {
    setPrevious(syncing);
    if (syncing && minimumOver) {
      setShowing(showing + 1);
    }
  }

  useEffect(() => {
    if (minimumOver) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setShownLongEnough(showing);
    }, SYNCING_SHOWN_AT_LEAST_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [minimumOver, showing]);

  return syncing || !minimumOver;
}
