export interface PlaceSpan {
  start: number;
  end: number;
}

export interface SearchedSecrets {
  longestForm: number;
  bytes: (bytes: Uint8Array) => Uint8Array;
  spans: (bytes: Uint8Array) => readonly PlaceSpan[];
}

export interface MaskedPlace extends PlaceSpan {
  secret: number;
  before: PlaceSpan & { hidden: readonly PlaceSpan[]; hash: string };
  size: number | null;
}

export interface MaskedFile {
  path: string | null;
  places: readonly MaskedPlace[];
}
