import { useFullScreen } from "~/hooks/use-full-screen";
import { hostPlatform } from "~/lib/host";
import { headerInset } from "~/lib/window-controls";

export function useWindowControlsInset(): `${number}px` {
  const fullScreen = useFullScreen();
  return `${headerInset({ platform: hostPlatform, fullScreen })}px`;
}
