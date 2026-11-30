import type { IDisposable, Terminal } from "@xterm/xterm";

import { cellSizeOf } from "~/features/terminal/lib/cell-size";
import { sgrWheel } from "~/features/terminal/lib/sgr-wheel";

type ModeParams = readonly (number | number[])[];

const SGR_MOUSE = 1006;
const SGR_PIXELS = 1016;

function clamp(value: number, highest: number): number {
  return Math.min(Math.max(value, 1), highest);
}

function cellAt(
  term: Terminal,
  event: WheelEvent,
): { col: number; row: number } {
  const screen = term.element?.querySelector(".xterm-screen");
  const box = screen?.getBoundingClientRect();
  const { width, height } = cellSizeOf(term);
  if (box === undefined || width <= 0 || height <= 0) return { col: 1, row: 1 };
  return {
    col: clamp(Math.floor((event.clientX - box.left) / width) + 1, term.cols),
    row: clamp(Math.floor((event.clientY - box.top) / height) + 1, term.rows),
  };
}

function reportsWheel(term: Terminal): boolean {
  const mode = term.modes.mouseTrackingMode;
  return mode !== "none" && mode !== "x10";
}

export function attachSgrWheel(term: Terminal): IDisposable {
  let sgr = false;
  let pixels = false;
  const set = (on: boolean) => (params: ModeParams) => {
    if (params.includes(SGR_MOUSE)) sgr = on;
    if (params.includes(SGR_PIXELS)) pixels = on;
    return false;
  };
  const reset = () => {
    sgr = false;
    pixels = false;
    return false;
  };
  const handlers = [
    term.parser.registerCsiHandler({ prefix: "?", final: "h" }, set(true)),
    term.parser.registerCsiHandler({ prefix: "?", final: "l" }, set(false)),
    term.parser.registerCsiHandler({ intermediates: "!", final: "p" }, reset),
    term.parser.registerEscHandler({ final: "c" }, reset),
  ];
  const reports = sgrWheel({
    cellHeight: () => cellSizeOf(term).height,
    rows: () => term.rows,
  });
  term.attachCustomWheelEventHandler((event) => {
    const modified =
      event.shiftKey || event.altKey || event.ctrlKey || event.metaKey;
    if (!sgr || pixels || modified || !reportsWheel(term)) return true;
    event.preventDefault();
    const sent = reports(event, cellAt(term, event));
    if (sent !== "") term.input(sent, true);
    return false;
  });
  return {
    dispose() {
      for (const handler of handlers) handler.dispose();
    },
  };
}
