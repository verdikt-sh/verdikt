export interface RollbackEvidence {
  known: { lastMutationId: number; cursor: number };
  answer: {
    lastMutationId: number | null;
    reached: number | null;
    follows: boolean | null;
  };
}

export interface RollbackClue {
  readonly name: string;
  betrays(evidence: RollbackEvidence): boolean;
}
