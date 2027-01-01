import type {
  ActivityFlow,
  BoardMember,
  Card,
  CardDocuments,
  TaskActivity,
} from "@repo/sdk";
import { create } from "zustand";

type Whole = { members: readonly BoardMember[]; cards: readonly Card[] };

type Delta = { cards: readonly Card[]; removed: readonly string[] };

type Scroll = { left: number; top: number };

type BoardWrites = {
  replace: (whole: Whole) => void;
  apply: (delta: Delta) => void;
  reset: (organisation: string) => void;
};

type BoardState = {
  organisation: string | null;
  members: readonly BoardMember[];
  cards: ReadonlyMap<string, Card>;
  columns: ReadonlyMap<string, readonly string[]>;
  scroll: Scroll;
  writes: BoardWrites;
};

type Columns = Map<string, readonly string[]>;

const NO_IDS: readonly string[] = [];

const TOP_LEFT: Scroll = { left: 0, top: 0 };

const EMPTY = {
  members: [],
  cards: new Map(),
  columns: new Map(),
  scroll: TOP_LEFT,
} satisfies Omit<BoardState, "organisation" | "writes">;

const useBoardStore = create<BoardState>()((set) => ({
  organisation: null,
  ...EMPTY,
  writes: {
    replace: ({ members, cards }) => {
      set((state) => {
        const next = new Map(
          cards.map((card) => [card.taskId, kept(state.cards, card)]),
        );
        return {
          members: sameMembers(state.members, members)
            ? state.members
            : members,
          cards: next,
          columns: columnsOf(next, state.columns),
        };
      });
    },
    apply: (delta) => {
      set((state) => applied(state, delta));
    },
    reset: (organisation) => {
      set((state) =>
        state.organisation === organisation
          ? state
          : { organisation, ...EMPTY },
      );
    },
  },
}));

function sameDocuments(one: CardDocuments, other: CardDocuments): boolean {
  return (
    one.count === other.count &&
    one.awayBytes === other.awayBytes &&
    one.isLoading === other.isLoading &&
    one.keptUntil === other.keptUntil &&
    one.isPinned === other.isPinned
  );
}

function sameCard(one: Card, other: Card): boolean {
  return (
    one.taskId === other.taskId &&
    one.memberId === other.memberId &&
    one.title === other.title &&
    sameDocuments(one.documents, other.documents) &&
    one.changedAt === other.changedAt &&
    sameActivity(one.activity, other.activity)
  );
}

function sameFlow(one: ActivityFlow | null, other: ActivityFlow | null) {
  if (one === null || other === null) {
    return one === other;
  }
  return (
    one.name === other.name &&
    one.personal === other.personal &&
    one.status === other.status &&
    one.step === other.step &&
    one.round === other.round &&
    one.index === other.index &&
    one.count === other.count &&
    one.paused === other.paused
  );
}

function sameActivity(
  one: TaskActivity | null,
  other: TaskActivity | null,
): boolean {
  if (one === null || other === null) {
    return one === other;
  }
  return (
    sameFlow(one.flow, other.flow) &&
    one.sessions === other.sessions &&
    one.working === other.working &&
    one.needsInput === other.needsInput &&
    one.failed === other.failed &&
    one.unread === other.unread
  );
}

function sameMembers(
  one: readonly BoardMember[],
  other: readonly BoardMember[],
): boolean {
  return (
    one.length === other.length &&
    one.every((member, index) => {
      const twin = other[index];
      return (
        twin !== undefined &&
        member.id === twin.id &&
        member.name === twin.name &&
        member.you === twin.you
      );
    })
  );
}

function sameIds(one: readonly string[], other: readonly string[]): boolean {
  return (
    one.length === other.length && one.every((id, index) => id === other[index])
  );
}

function kept(previous: ReadonlyMap<string, Card>, card: Card): Card {
  const known = previous.get(card.taskId);
  return known !== undefined && sameCard(known, card) ? known : card;
}

function sorted(
  ids: Iterable<string>,
  cards: ReadonlyMap<string, Card>,
): string[] {
  const changedAt = (id: string) => cards.get(id)?.changedAt ?? "";
  return [...ids].toSorted((one, other) => {
    const byChange = changedAt(other).localeCompare(changedAt(one));
    return byChange === 0 ? one.localeCompare(other) : byChange;
  });
}

function columnOf(
  ids: readonly string[],
  previous: readonly string[] | undefined,
): readonly string[] {
  return previous !== undefined && sameIds(previous, ids) ? previous : ids;
}

function columnsOf(
  cards: ReadonlyMap<string, Card>,
  previous: ReadonlyMap<string, readonly string[]>,
): Columns {
  const ids = new Map<string, string[]>();
  for (const card of cards.values()) {
    const column = ids.get(card.memberId) ?? [];
    column.push(card.taskId);
    ids.set(card.memberId, column);
  }
  const columns: Columns = new Map();
  for (const [memberId, column] of ids) {
    columns.set(
      memberId,
      columnOf(sorted(column, cards), previous.get(memberId)),
    );
  }
  return columns;
}

function applied(state: BoardState, { cards, removed }: Delta) {
  const next = new Map(state.cards);
  const touched = new Map<string, Set<string>>();
  const touch = (memberId: string) => {
    const ids = touched.get(memberId);
    if (ids !== undefined) return ids;
    const fresh = new Set(state.columns.get(memberId) ?? NO_IDS);
    touched.set(memberId, fresh);
    return fresh;
  };
  for (const taskId of removed) {
    const gone = next.get(taskId);
    if (gone === undefined) continue;
    next.delete(taskId);
    touch(gone.memberId).delete(taskId);
  }
  for (const card of cards) {
    const known = next.get(card.taskId);
    if (known !== undefined && sameCard(known, card)) continue;
    next.set(card.taskId, card);
    if (known !== undefined && known.memberId !== card.memberId) {
      touch(known.memberId).delete(card.taskId);
    }
    touch(card.memberId).add(card.taskId);
  }
  if (touched.size === 0) return state;
  const columns: Columns = new Map(state.columns);
  for (const [memberId, ids] of touched) {
    columns.set(
      memberId,
      columnOf(sorted(ids, next), state.columns.get(memberId)),
    );
  }
  return { cards: next, columns };
}

export function useBoardMembers(): readonly BoardMember[] {
  return useBoardStore((state) => state.members);
}

export function useBoardEmpty(): boolean {
  return useBoardStore(
    (state) => state.members.length > 0 && state.cards.size === 0,
  );
}

export function useBoardColumn(memberId: string): readonly string[] {
  return useBoardStore((state) => state.columns.get(memberId) ?? NO_IDS);
}

export function useBoardCard(taskId: string): Card | undefined {
  return useBoardStore((state) => state.cards.get(taskId));
}

export function readBoardCard(taskId: string): Card | undefined {
  return useBoardStore.getState().cards.get(taskId);
}

export function useBoardWrites(): BoardWrites {
  return useBoardStore((state) => state.writes);
}

export function readBoardScroll(): Scroll {
  return useBoardStore.getState().scroll;
}

export function keepBoardScroll(scroll: Scroll): void {
  useBoardStore.setState({ scroll });
}
