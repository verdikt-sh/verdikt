type WheelDelta = Pick<WheelEvent, "deltaY" | "deltaMode">;

type Cell = { col: number; row: number };

type SgrWheelGrid = {
  cellHeight: () => number;
  rows: () => number;
};

const DELTA_LINE = 1;
const DELTA_PAGE = 2;
const WHEEL_UP = 64;
const WHEEL_DOWN = 65;

function pixelsOf({ deltaY, deltaMode }: WheelDelta, grid: SgrWheelGrid) {
  if (deltaMode === DELTA_LINE) return deltaY * grid.cellHeight();
  if (deltaMode === DELTA_PAGE) return deltaY * grid.rows() * grid.cellHeight();
  return deltaY;
}

export function sgrWheel(
  grid: SgrWheelGrid,
): (delta: WheelDelta, at: Cell) => string {
  let pixels = 0;
  return (delta, at) => {
    const height = grid.cellHeight();
    if (height <= 0) return "";
    const added = pixelsOf(delta, grid);
    if (added === 0) return "";
    if (Math.sign(added) !== Math.sign(pixels)) pixels = 0;
    pixels += added;
    const lines = Math.trunc(pixels / height);
    pixels -= lines * height;
    const button = lines < 0 ? WHEEL_UP : WHEEL_DOWN;
    return `\u001B[<${String(button)};${String(at.col)};${String(at.row)}M`.repeat(
      Math.abs(lines),
    );
  };
}
