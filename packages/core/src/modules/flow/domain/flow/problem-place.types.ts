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
