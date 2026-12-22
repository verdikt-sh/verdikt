export interface NamedMember {
  readonly id: string;
  readonly name: string;
}

export interface DirectoryEntry extends NamedMember {
  readonly listed: boolean;
  readonly email: string | null;
}

export interface SessionMember {
  readonly id: string;
  readonly email: string;
}

export interface KnownMember {
  readonly name: string;
  readonly email: string | null;
}
