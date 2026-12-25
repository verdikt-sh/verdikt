export interface ExhaustiveKind {
  name: string;
  weight: number;
  isInFirstPass: boolean;
  asksToPrune: boolean;
  suite: string;
  title: string;
  env: Readonly<Record<string, string>>;
}

export const EXHAUSTIVE_KINDS: readonly ExhaustiveKind[] = [
  {
    name: "exhaustive, pruned",
    weight: 1,
    isInFirstPass: true,
    asksToPrune: true,
    suite: "exhaustiveSuite",
    title: "holds its laws over every sequence",
    env: { VERDIKT_ORACLE_EXHAUSTIVE: "1", VERDIKT_ORACLE_PRUNING: "on" },
  },
  {
    name: "exhaustive, unpruned",
    weight: 0.5,
    isInFirstPass: false,
    asksToPrune: false,
    suite: "exhaustiveSuite",
    title: "holds its laws over every sequence",
    env: { VERDIKT_ORACLE_EXHAUSTIVE: "1", VERDIKT_ORACLE_PRUNING: "off" },
  },
  {
    name: "faults",
    weight: 5,
    isInFirstPass: true,
    asksToPrune: false,
    suite: "serviceSuite",
    title: "holds its laws over a fault at every port call",
    env: { VERDIKT_ORACLE_EXHAUSTIVE: "1" },
  },
  {
    name: "interleavings",
    weight: 5,
    isInFirstPass: true,
    asksToPrune: false,
    suite: "serviceSuite",
    title: "holds its laws over every order of overlapping operations",
    env: { VERDIKT_ORACLE_EXHAUSTIVE: "1" },
  },
];
