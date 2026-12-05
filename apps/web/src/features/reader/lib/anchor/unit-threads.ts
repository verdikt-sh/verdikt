import type { AnchorMark } from "~/features/reader/lib/anchor/paint";
import type {
  AnchorUnit,
  UnitKind,
} from "~/features/reader/lib/anchor/quote-anchor";
import type { Placement } from "~/lib/comment-anchor";

export type OpenUnit = { unit: number; kind: UnitKind };

export type UnitCount = {
  unit: number;
  kind: UnitKind;
  count: number;
  open: boolean;
  unread: boolean;
};

export type ThreadsByUnit = ReadonlyMap<
  number,
  ReadonlyMap<number, readonly string[]>
>;

type RowComments = {
  open: OpenUnit | null;
  counts: readonly UnitCount[];
  toggled: (unit: number) => string | null;
};

const NO_COUNTS: readonly UnitCount[] = [];

export function threadsByUnit(marks: readonly AnchorMark[]): ThreadsByUnit {
  const grouped = new Map<number, Map<number, string[]>>();
  for (const { id, placement } of marks) {
    const units = grouped.get(placement.block) ?? new Map<number, string[]>();
    units.set(placement.unit, [...(units.get(placement.unit) ?? []), id]);
    grouped.set(placement.block, units);
  }
  return grouped;
}

function unitOf(units: readonly AnchorUnit[], unit: number): OpenUnit | null {
  const kind = units[unit]?.kind;
  return kind === undefined ? null : { unit, kind };
}

export function rowComments({
  index,
  units,
  threads,
  chosen,
  selected,
  unread,
}: {
  index: number;
  units: readonly AnchorUnit[];
  threads: ThreadsByUnit;
  chosen: Placement | null;
  selected: string | null;
  unread: ReadonlySet<string>;
}): RowComments {
  const own = threads.get(index);
  const shows = (ids: readonly string[]): boolean =>
    selected !== null && ids.includes(selected);
  return {
    open: chosen?.block === index ? unitOf(units, chosen.unit) : null,
    counts:
      own === undefined
        ? NO_COUNTS
        : [...own].flatMap(([unit, ids]): UnitCount[] => {
            const kind = units[unit]?.kind;
            return kind === undefined
              ? []
              : [
                  {
                    unit,
                    kind,
                    count: ids.length,
                    open: shows(ids),
                    unread: ids.some((id) => unread.has(id)),
                  },
                ];
          }),
    toggled: (unit) => {
      const ids = own?.get(unit) ?? [];
      return shows(ids) ? null : (ids[0] ?? null);
    },
  };
}
