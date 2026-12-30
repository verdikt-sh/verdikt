import type { Space } from "~/lib/in-space";

export type AppScreen = { to: string; search: object };

const HOME: AppScreen = { to: "/", search: {} };

const SCREENS_OF_A_SPACE =
  /^\/(?:tasks|board|insights|automations|archived)(?:\/|$)/u;

let last: { screen: AppScreen; space: Space } = { screen: HOME, space: null };

export function rememberAppScreen(screen: AppScreen, space: Space): void {
  last = { screen, space };
}

export function lastAppScreen(shown: Space): AppScreen {
  const { screen, space } = last;
  return space !== shown && SCREENS_OF_A_SPACE.test(screen.to) ? HOME : screen;
}
