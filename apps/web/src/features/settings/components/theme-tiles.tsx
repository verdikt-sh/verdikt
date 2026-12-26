import { THEMES } from "@repo/sdk/themes";
import { Check } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import {
  type Theme,
  ThemeScope,
} from "~/features/settings/components/theme-scope";

type ThemeTilesProps = {
  mode: Theme["mode"];
  used: Theme["id"] | null;
  onPick: (theme: Theme) => void;
  onPreview: (theme: Theme | null) => void;
};

function MiniWindow() {
  return (
    <Card size="snippet" className="h-19 flex-row">
      <div className="flex w-[32%] flex-col gap-1.25 border-r bg-sidebar px-1.75 pt-3">
        <div className="h-0.75 w-4/5 rounded-full bg-foreground/75" />
        <div className="h-0.75 w-3/5 rounded-full bg-muted-foreground/60" />
        <div className="h-0.75 w-7/10 rounded-full bg-muted-foreground/60" />
      </div>
      <div className="flex flex-1 flex-col gap-1.25 bg-background px-2.25 pt-3">
        <div className="h-1 w-1/2 rounded-full bg-foreground" />
        <div className="h-0.75 w-9/10 rounded-full bg-muted-foreground/60" />
        <div className="h-0.75 w-3/4 rounded-full bg-muted-foreground/60" />
        <div className="mt-1 h-2.25 w-2/5 rounded-xs bg-brand" />
      </div>
    </Card>
  );
}

export function ThemeTiles({ mode, used, onPick, onPreview }: ThemeTilesProps) {
  return (
    <div
      className="grid grid-cols-[repeat(auto-fill,minmax(8rem,1fr))] gap-x-3 gap-y-4"
      onMouseLeave={() => {
        onPreview(null);
      }}
    >
      {THEMES.filter((theme) => theme.mode === mode).map((theme) => (
        <Button
          key={theme.id}
          variant="picture-tile"
          size="picture-tile"
          aria-pressed={theme.id === used}
          onMouseEnter={() => {
            onPreview(theme);
          }}
          onFocus={() => {
            onPreview(theme);
          }}
          onBlur={() => {
            onPreview(null);
          }}
          onClick={() => {
            onPick(theme);
          }}
        >
          <span className="block rounded-md ring-offset-2 ring-offset-background group-hover/button:ring-1 group-hover/button:ring-foreground/30 group-aria-pressed/button:ring-2 group-aria-pressed/button:ring-foreground group-focus-visible/button:ring-2 group-focus-visible/button:ring-ring">
            <ThemeScope theme={theme}>
              <MiniWindow />
            </ThemeScope>
          </span>
          <span className="flex items-center gap-1 text-command group-aria-pressed/button:font-medium">
            <span className="min-w-0 truncate">{theme.label}</span>
            {theme.id === used && (
              <Check aria-hidden="true" className="size-3 shrink-0" />
            )}
          </span>
        </Button>
      ))}
    </div>
  );
}
