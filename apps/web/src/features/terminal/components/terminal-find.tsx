import { useState } from "react";

import { FindBar } from "~/components/find-bar";
import type {
  FindMove,
  FindResults,
} from "~/features/terminal/lib/xterm-factory";
import { useShortcut } from "~/hooks/use-shortcut";

type TerminalFindProps = {
  root: HTMLElement | null;
  results: FindResults;
  find: (query: string, move: FindMove) => void;
  stopFind: () => void;
  focusTerminal: () => void;
};

export function TerminalFind({
  root,
  results,
  find,
  stopFind,
  focusTerminal,
}: TerminalFindProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [focusToken, setFocusToken] = useState(0);
  useShortcut("find", () => {
    const active = root?.ownerDocument.activeElement ?? null;
    if (root === null || active === null || !root.contains(active)) return;
    setOpen(true);
    setFocusToken((token) => token + 1);
    if (query !== "") find(query, 0);
  });
  if (!open) return null;
  const close = (): void => {
    setOpen(false);
    stopFind();
    focusTerminal();
  };
  return (
    <FindBar
      label="Find in terminal"
      query={query}
      current={results.current}
      total={results.total}
      pending={false}
      focusToken={focusToken}
      onQuery={(next) => {
        setQuery(next);
        find(next, 0);
      }}
      onNext={() => {
        find(query, 1);
      }}
      onPrevious={() => {
        find(query, -1);
      }}
      onClose={close}
    />
  );
}
