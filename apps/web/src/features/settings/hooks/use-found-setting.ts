import { createContext, type RefObject, use, useEffect } from "react";

export type FoundSetting = { id: string; key: string };

export const FoundSettingContext = createContext<FoundSetting | null>(null);

const HIGHLIGHT_MS = 1400;

function highlight(row: HTMLElement): void {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  row.animate(
    [{ background: "var(--accent)" }, { background: "transparent" }],
    {
      duration: HIGHLIGHT_MS,
      easing: still ? "steps(1, end)" : "ease-in",
    },
  );
}

export function useFoundSetting(
  row: RefObject<HTMLElement | null>,
  id: string | undefined,
): void {
  const found = use(FoundSettingContext);
  const key = found !== null && found.id === id ? found.key : null;
  useEffect(() => {
    if (key === null || row.current === null) {
      return;
    }
    row.current.scrollIntoView({ block: "center" });
    highlight(row.current);
  }, [key, row]);
}
