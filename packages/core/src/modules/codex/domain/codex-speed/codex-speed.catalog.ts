export const CODEX_FAST_TIER = "priority";

export const CODEX_STANDARD_TIER = "default";

const NAMES_OF_THE_SETTINGS: Readonly<Record<string, string>> = {
  auto: CODEX_STANDARD_TIER,
  fast: CODEX_FAST_TIER,
};

const SPEED_MARK = "Verdikt speed: ";

const SPEED_LINE = new RegExp(
  `^${SPEED_MARK}(?<tier>\\S+) from (?<from>\\S+)$`,
  "mu",
);

const STARTS_WITHIN_MS = 30_000;

export interface CodexSpeedMark {
  tier: string;
  from: Date;
}

export function codexTierOf(name: string): string {
  return NAMES_OF_THE_SETTINGS[name] ?? name;
}

export function speedMarkOf({ tier, from }: CodexSpeedMark): string {
  return `${SPEED_MARK}${tier} from ${from.toISOString()}`;
}

export function tierMarkedIn(text: string, startedAt: Date): string | null {
  const { tier = null, from = "" } = SPEED_LINE.exec(text)?.groups ?? {};
  const waited = startedAt.getTime() - Date.parse(from);
  return waited >= 0 && waited <= STARTS_WITHIN_MS ? tier : null;
}
