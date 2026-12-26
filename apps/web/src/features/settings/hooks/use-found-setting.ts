import {
  createContext,
  type RefObject,
  use,
  useEffect,
  useEffectEvent,
} from "react";

import type { Setting } from "~/features/settings/lib/setting";

type FoundSetting = { setting: Setting; onShown: () => void };

export const FoundSettingContext = createContext<FoundSetting | null>(null);

const HIGHLIGHT_MS = 1400;

function bleeding(color: string): Keyframe {
  return { background: color, boxShadow: `-8px 0 ${color}, 8px 0 ${color}` };
}

function highlight(row: HTMLElement): void {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  row.animate([bleeding("var(--accent)"), bleeding("transparent")], {
    duration: HIGHLIGHT_MS,
    easing: still ? "steps(1, end)" : "ease-in",
  });
}

export function useFoundSetting(
  row: RefObject<HTMLElement | null>,
  id: string | undefined,
): void {
  const found = use(FoundSettingContext);
  const isFound = found !== null && found.setting.id === id;
  const onShown = useEffectEvent(() => {
    found?.onShown();
  });
  useEffect(() => {
    if (!isFound || row.current === null) {
      return;
    }
    const tall = row.current.offsetHeight > window.innerHeight / 2;
    row.current.scrollIntoView({ block: tall ? "start" : "center" });
    highlight(row.current);
    onShown();
  }, [isFound, row]);
}
