import { LoadingIndicator } from "~/components/loading-indicator";
import { loadedCode, loadedComponent } from "~/lib/loaded-code";

export const TERMINAL_VIEW = loadedCode(async () => {
  const view = await import("~/features/terminal/components/terminal-view");
  await view.terminalFontLoaded;
  return view.TerminalView;
}, "terminal");

export const LoadedTerminalView = loadedComponent(
  TERMINAL_VIEW,
  <LoadingIndicator />,
);
