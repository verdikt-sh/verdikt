export const ANSWERER_KINDS = ["person", "step", "script"] as const;

export type AnswererKind = (typeof ANSWERER_KINDS)[number];

export interface Answerer {
  kind: AnswererKind;
  by: string | null;
  via: string | null;
  note: string | null;
  script: string | null;
}

export const IN_APP_ANSWERER: Answerer = {
  kind: "person",
  by: null,
  via: null,
  note: null,
  script: null,
};
