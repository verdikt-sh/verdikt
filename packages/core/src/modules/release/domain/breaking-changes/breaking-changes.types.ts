export interface ReleaseNotes {
  version: string;
  url: string;
  notes: string;
  isInstallable: boolean;
}

export interface ReleaseHistory {
  releases: ReleaseNotes[];
  isWhole: boolean;
}

export interface BreakingChange {
  version: string;
  text: string;
}

export interface BreakingChanges {
  changes: BreakingChange[];
  isComplete: boolean;
}
