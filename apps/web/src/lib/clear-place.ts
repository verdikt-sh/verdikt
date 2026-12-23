export type Box = { left: number; top: number; right: number; bottom: number };

export type Size = { width: number; height: number };

export type Corner = "top-right" | "bottom-right";

export type Place = { x: number; y: number };

type Search = {
  size: Size;
  corner: Corner;
  area: Box;
  actions: readonly Box[];
  from: Place;
};

const STEP = 12;

export const AT_CORNER: Place = { x: 0, y: 0 };

function boxAt(
  { x, y }: Place,
  { size, corner, area }: Pick<Search, "size" | "corner" | "area">,
): Box {
  const right = area.right - x;
  const top =
    corner === "top-right" ? area.top + y : area.bottom - y - size.height;
  return {
    left: right - size.width,
    right,
    top,
    bottom: top + size.height,
  };
}

function covers(box: Box, action: Box): boolean {
  return (
    box.left < action.right &&
    action.left < box.right &&
    box.top < action.bottom &&
    action.top < box.bottom
  );
}

function coveredAt(place: Place, search: Search): number {
  const box = boxAt(place, search);
  return search.actions.filter((action) => covers(box, action)).length;
}

function placesByDistance({ size, area }: Search): Place[] {
  const columns = Math.max(0, area.right - area.left - size.width) / STEP;
  const rows = Math.max(0, area.bottom - area.top - size.height) / STEP;
  const places: Place[] = [];
  for (let column = 0; column <= columns; column += 1) {
    for (let row = 0; row <= rows; row += 1) {
      places.push({ x: column * STEP, y: row * STEP });
    }
  }
  return places.toSorted((a, b) => a.x + a.y - (b.x + b.y));
}

export function clearPlace(search: Search): Place {
  if (coveredAt(search.from, search) === 0) {
    return search.from;
  }
  let best = AT_CORNER;
  let fewest = Infinity;
  for (const place of placesByDistance(search)) {
    const covered = coveredAt(place, search);
    if (covered === 0) {
      return place;
    }
    if (covered < fewest) {
      best = place;
      fewest = covered;
    }
  }
  return best;
}
