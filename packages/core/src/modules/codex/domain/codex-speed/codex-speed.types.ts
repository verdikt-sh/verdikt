export interface CodexModelTiers {
  slug: string;
  tiers: readonly string[];
  defaultTier: string | null;
}

export interface CodexOwnSpeed {
  model: string | null;
  serviceTier: string | null;
}

export interface CodexSpeedChoice {
  model: string | null;
  fastMode: boolean | null;
}
