import { type Theme, themeSchema } from "@repo/sdk/preference";

import {
  RadioGroup,
  RadioGroupItem,
  RadioGroupMark,
} from "~/components/ui/radio-group";

type ThemeCardsProps = {
  theme: Theme;
  onChange: (theme: Theme) => void;
};

type ThemeOption = { theme: Theme; label: string; detail?: string };

const OPTIONS: ThemeOption[] = [
  { theme: "system", label: "System", detail: "Follows the system" },
  { theme: "light", label: "Light" },
  { theme: "dark", label: "Dark" },
];

const SIDEBAR_LINES = ["w-4/5", "w-16/25", "w-18/25", "w-14/25"];
const CONTENT_LINES = ["w-9/10", "w-19/25", "w-21/25", "w-3/5"];

type PreviewLook = "light" | "dark";

const PREVIEW_CLASSES: Record<
  PreviewLook,
  { page: string; sidebar: string; line: string; strong: string }
> = {
  light: {
    page: "bg-preview-light",
    sidebar: "bg-preview-light-muted",
    line: "bg-preview-dark/10",
    strong: "bg-preview-dark/22",
  },
  dark: {
    page: "bg-preview-dark",
    sidebar: "bg-preview-dark-muted",
    line: "bg-preview-light/14",
    strong: "bg-preview-light/32",
  },
};

function Preview({ look }: { look: PreviewLook }) {
  const { page, sidebar, line, strong } = PREVIEW_CLASSES[look];
  return (
    <div className={`flex size-full ${page}`}>
      <div className={`w-[34%] space-y-1.5 px-2 pt-6 ${sidebar}`}>
        {SIDEBAR_LINES.map((width, index) => (
          <span
            key={width}
            className={`block h-0.75 rounded-full ${width} ${index === 1 ? strong : line}`}
          />
        ))}
      </div>
      <div className="flex-1 space-y-1.5 px-2.5 pt-3">
        <span className={`block h-1 w-1/2 rounded-full ${strong}`} />
        {CONTENT_LINES.map((width) => (
          <span
            key={width}
            className={`block h-0.75 rounded-full ${width} ${line}`}
          />
        ))}
      </div>
    </div>
  );
}

function ThemePreview({ theme }: { theme: Theme }) {
  if (theme === "system") {
    return (
      <div className="relative size-full">
        <Preview look="light" />
        <div className="absolute inset-0 [clip-path:polygon(100%_0,100%_100%,0_100%)]">
          <Preview look="dark" />
        </div>
      </div>
    );
  }
  return <Preview look={theme} />;
}

export function ThemeCards({ theme, onChange }: ThemeCardsProps) {
  return (
    <RadioGroup
      aria-label="Theme"
      value={theme}
      onValueChange={(value) => {
        const chosen = themeSchema.safeParse(value);
        if (chosen.success) {
          onChange(chosen.data);
        }
      }}
      className="grid-cols-1 sm:grid-cols-3"
    >
      {OPTIONS.map((option) => (
        <RadioGroupItem
          key={option.theme}
          value={option.theme}
          variant="card"
          aria-label={option.label}
        >
          <div className="h-21.5 overflow-hidden rounded-md border">
            <ThemePreview theme={option.theme} />
          </div>
          <div className="flex items-center gap-2 px-1 pt-2 pb-0.5">
            <RadioGroupMark />
            <span className="text-body font-medium">{option.label}</span>
            {option.detail !== undefined && (
              <span className="ml-auto truncate text-note-muted">
                {option.detail}
              </span>
            )}
          </div>
        </RadioGroupItem>
      ))}
    </RadioGroup>
  );
}
