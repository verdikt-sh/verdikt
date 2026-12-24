export interface SourceMark {
  start: number;
  end: number;
}

export interface SourceLine {
  number: number;
  text: string;
  mark: SourceMark | null;
}

export interface ProblemPlace {
  line: number;
  column: number | null;
  excerpt: SourceLine[];
}

export interface WrittenReference {
  step: number;
  written: string;
  place: ProblemPlace | null;
}

export interface DefinitionPlaces {
  steps: ProblemPlace | null;
  ids: (ProblemPlace | null)[];
  references: WrittenReference[];
}
