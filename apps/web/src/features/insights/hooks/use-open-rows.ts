import { useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import {
  type CostPath,
  type OpenPaths,
  pathId,
} from "~/features/insights/lib/cost-rows";

type OpenState = { paths: OpenPaths; whole: ReadonlySet<string> };

export type OpenRows = {
  paths: OpenPaths;
  whole: ReadonlySet<string>;
  toggle: (path: CostPath) => void;
  show: (path: CostPath) => void;
  showWhole: (level: string) => void;
};

const NOTHING_OPEN: OpenState = { paths: new Map(), whole: new Set() };

const PLACES_HELD = 50;

const heldByHistoryEntry = new Map<string, OpenState>();

function hold(entry: string, state: OpenState): void {
  heldByHistoryEntry.delete(entry);
  heldByHistoryEntry.set(entry, state);
  const [oldest] = heldByHistoryEntry.keys();
  if (heldByHistoryEntry.size > PLACES_HELD && oldest !== undefined) {
    heldByHistoryEntry.delete(oldest);
  }
}

function toggled(paths: OpenPaths, path: CostPath): OpenPaths {
  const id = pathId(path);
  return paths.has(id)
    ? new Map([...paths].filter(([known]) => known !== id))
    : new Map([...paths, [id, path]]);
}

export function useOpenRows(): OpenRows {
  const entry = useRouterState({
    select: ({ location }) => location.state.key ?? "",
  });
  const [state, setState] = useState(
    () => heldByHistoryEntry.get(entry) ?? NOTHING_OPEN,
  );
  useEffect(() => {
    hold(entry, state);
  }, [entry, state]);
  return {
    ...state,
    toggle: (path) => {
      setState(({ paths, whole }) => ({ paths: toggled(paths, path), whole }));
    },
    show: (path) => {
      setState(({ paths, whole }) => ({
        paths: new Map([...paths, [pathId(path), path]]),
        whole,
      }));
    },
    showWhole: (level) => {
      setState(({ paths, whole }) => ({
        paths,
        whole: new Set([...whole, level]),
      }));
    },
  };
}
