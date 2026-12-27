import type { ArchivedAutomation } from "@repo/sdk";

export type ArchivedFolds = {
  open: ReadonlySet<string>;
  closed: ReadonlySet<string>;
};

type Fold = { automationId: string; folded: boolean; shown: Shown };

type Shown = {
  automations: readonly ArchivedAutomation[];
  search: string;
  alone: boolean;
};

export const ALL_FOLDED: ArchivedFolds = { open: new Set(), closed: new Set() };

function firstAlone(
  { open }: ArchivedFolds,
  { automations, search, alone }: Shown,
): string | null {
  const [first] = automations;
  return alone &&
    search === "" &&
    first !== undefined &&
    !automations.some(({ automationId }) => open.has(automationId))
    ? first.automationId
    : null;
}

export function openAutomations(
  folds: ArchivedFolds,
  shown: Shown,
): ReadonlySet<string> {
  const first = firstAlone(folds, shown);
  return new Set(
    shown.automations
      .filter(
        ({ automationId, runsFound }) =>
          !folds.closed.has(automationId) &&
          (folds.open.has(automationId) ||
            automationId === first ||
            (shown.search !== "" && runsFound > 0)),
      )
      .map(({ automationId }) => automationId),
  );
}

export function withFold(
  folds: ArchivedFolds,
  { automationId, folded, shown }: Fold,
): ArchivedFolds {
  const first = firstAlone(folds, shown);
  const open = first === null ? folds.open : new Set([...folds.open, first]);
  const without = (ids: ReadonlySet<string>) =>
    new Set([...ids].filter((id) => id !== automationId));
  if (!folded) {
    return {
      open: new Set([...open, automationId]),
      closed: without(folds.closed),
    };
  }
  return {
    open: shown.search === "" ? without(open) : open,
    closed: new Set([...folds.closed, automationId]),
  };
}

export function withNothingClosed({ open }: ArchivedFolds): ArchivedFolds {
  return { open, closed: new Set() };
}
