import { useEffect, useState } from "react";

const SYNCING_SHOWN_AT_LEAST_MS = 400;

export function useShownSyncing(syncing: boolean): boolean {
  const [previous, setPrevious] = useState(syncing);
  const [sync, setSync] = useState(syncing ? 1 : 0);
  const [shownEnough, setShownEnough] = useState(0);

  if (previous !== syncing) {
    setPrevious(syncing);
    if (syncing) {
      setSync(sync + 1);
    }
  }

  useEffect(() => {
    if (shownEnough === sync) {
      return undefined;
    }
    const timer = setTimeout(() => {
      setShownEnough(sync);
    }, SYNCING_SHOWN_AT_LEAST_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [sync, shownEnough]);

  return syncing || shownEnough !== sync;
}
