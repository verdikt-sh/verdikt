import type { HostTheme } from "@repo/host/host-protocol";

export function withTheme(
  html: string,
  { lightTheme, darkTheme }: HostTheme,
): string {
  return html.replace(
    "<html",
    `<html data-light-theme="${lightTheme}" data-dark-theme="${darkTheme}"`,
  );
}
