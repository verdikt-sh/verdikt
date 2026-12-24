export const TRANSCRIPT_PORT = Symbol("TRANSCRIPT_PORT");

export interface TranscriptLine {
  text: string;
  end: number;
}

export interface TranscriptRead {
  file: string;
  offset: number;
  maxLines: number;
}

export interface TranscriptEnd {
  file: string;
  maxBytes: number;
}

export interface TranscriptPort {
  linesFrom(read: TranscriptRead): Promise<readonly TranscriptLine[]>;
  lastLines(end: TranscriptEnd): Promise<readonly string[]>;
}
