export type Box = { left: number; top: number; right: number; bottom: number };

export type Size = { width: number; height: number };

export type Action = Box & { cost: number };

export type Corner = "top-right" | "bottom-right";

export type Place = { x: number; y: number };

export type Sizes = { unfolded: Size; folded: Size };

type Asked = Sizes & {
  corner: Corner;
  area: Box;
  actions: readonly Action[];
  from: Place;
};

type Search = Omit<Asked, keyof Sizes> & { size: Size; room: number };

const STEP = 12;

const DISMISS_ROOM = 10;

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

function covers(box: Box, { action, room }: { action: Box; room: number }) {
  return (
    box.left - room < action.right &&
    action.left < box.right + room &&
    box.top - room < action.bottom &&
    action.top < box.bottom + room
  );
}

function costAt(place: Place, search: Search): number {
  const box = boxAt(place, search);
  const { room } = search;
  return search.actions
    .filter((action) => covers(box, { action, room }))
    .reduce((total, { cost }) => total + cost, 0);
}

function isIn(place: Place, search: Search): boolean {
  const { left, top, right, bottom } = boxAt(place, search);
  const { area } = search;
  return (
    left >= area.left &&
    top >= area.top &&
    right <= area.right &&
    bottom <= area.bottom
  );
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

function clearPlaceFor(search: Search): Place | null {
  const { from } = search;
  if (isIn(from, search) && costAt(from, search) === 0) {
    return from;
  }
  return (
    placesByDistance(search).find((place) => costAt(place, search) === 0) ??
    null
  );
}

function leastCostlyOf(places: readonly Place[], search: Search): Place {
  let best = AT_CORNER;
  let least = Number.POSITIVE_INFINITY;
  for (const place of places) {
    const cost = costAt(place, search);
    if (cost < least) {
      best = place;
      least = cost;
    }
  }
  return best;
}

export function clearPlace({ unfolded, folded, ...asked }: Asked): Place {
  const open = { ...asked, size: unfolded, room: DISMISS_ROOM };
  const closed = { ...asked, size: folded, room: DISMISS_ROOM };
  const clear = clearPlaceFor(open);
  if (clear !== null) {
    return clear;
  }
  const clearOnceFolded = placesByDistance(open).filter(
    (place) => costAt(place, closed) === 0,
  );
  return clearOnceFolded.length > 0
    ? leastCostlyOf(clearOnceFolded, open)
    : (clearPlaceFor(closed) ??
        leastCostlyOf(placesByDistance(closed), { ...closed, room: 0 }));
}
