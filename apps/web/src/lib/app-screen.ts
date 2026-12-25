export type AppScreen = { to: string; search: object };

const HOME: AppScreen = { to: "/", search: {} };

const ORGANISATION_SCREENS = /^\/board(?:\/|$)/u;

let last = HOME;

export function rememberAppScreen(screen: AppScreen): void {
  last = screen;
}

export function lastAppScreen({
  inOrganisation,
}: {
  inOrganisation: boolean;
}): AppScreen {
  return !inOrganisation && ORGANISATION_SCREENS.test(last.to) ? HOME : last;
}
