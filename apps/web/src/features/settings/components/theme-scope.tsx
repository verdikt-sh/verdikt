import type { THEMES } from "@repo/sdk/themes";

export type Theme = (typeof THEMES)[number];

type ThemeScopeProps = { theme: Theme; children: React.ReactNode };

export function ThemeScope({ theme, children }: ThemeScopeProps) {
  return theme.mode === "dark" ? (
    <div aria-hidden="true" className="dark" data-dark-theme={theme.id}>
      {children}
    </div>
  ) : (
    <div aria-hidden="true" className="light" data-light-theme={theme.id}>
      {children}
    </div>
  );
}
