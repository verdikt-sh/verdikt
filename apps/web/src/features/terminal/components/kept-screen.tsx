import { useLayoutEffect, useState } from "react";

import { TERMINAL_SURFACES } from "~/features/terminal/lib/terminal-surface";
import {
  hasKeptXterm,
  keepLastScreen,
  showKeptXterm,
} from "~/features/terminal/lib/xterm-keep";
import { xtermTheme } from "~/features/terminal/lib/xterm-theme";
import { cn } from "~/lib/cn";
import { hostPlatform } from "~/lib/host";

type KeptScreenProps = { place: string; lastScreen?: string | null };

function pageTheme() {
  return xtermTheme(undefined, { surface: "page" });
}

async function xtermFactoryOnceFontLoaded() {
  const [view, factory] = await Promise.all([
    import("~/features/terminal/components/terminal-view"),
    import("~/features/terminal/lib/xterm-factory"),
  ]);
  await view.terminalFontLoaded;
  return factory.createXterm;
}

export function KeptScreen({ place, lastScreen = null }: KeptScreenProps) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (container === null) {
      return undefined;
    }
    if (lastScreen === null || hasKeptXterm(place)) {
      return showKeptXterm({ place, into: container });
    }
    let left = false;
    let hide = (): void => undefined;
    void xtermFactoryOnceFontLoaded().then((createXterm) => {
      if (left) {
        return;
      }
      keepLastScreen(
        {
          place,
          into: container,
          screen: lastScreen,
          height: container.parentElement?.clientHeight ?? 0,
        },
        (element, callbacks) =>
          createXterm(element, {
            ...callbacks,
            theme: pageTheme,
            platform: hostPlatform,
          }),
      );
      hide = showKeptXterm({ place, into: container });
    });
    return () => {
      left = true;
      hide();
    };
  }, [container, place, lastScreen]);

  return (
    <div
      className={cn(
        "flex min-h-0 flex-1 flex-col-reverse overflow-hidden font-mono text-body opacity-55 saturate-50",
        TERMINAL_SURFACES.page.inset,
      )}
    >
      <div className="grow shrink-0">
        <div ref={setContainer} inert aria-hidden="true" />
      </div>
    </div>
  );
}
