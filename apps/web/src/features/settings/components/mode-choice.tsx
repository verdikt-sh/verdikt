import { type ThemeMode, themeModeSchema } from "@repo/sdk/preference";

import { RadioGroup, RadioGroupItem } from "~/components/ui/radio-group";

const MODES: readonly { mode: ThemeMode; label: string }[] = [
  { mode: "system", label: "System" },
  { mode: "light", label: "Light" },
  { mode: "dark", label: "Dark" },
];

type ModeChoiceProps = {
  mode: ThemeMode;
  labelledBy: string;
  onChange: (mode: ThemeMode) => void;
};

export function ModeChoice({ mode, labelledBy, onChange }: ModeChoiceProps) {
  return (
    <RadioGroup
      layout="segments"
      aria-labelledby={labelledBy}
      value={mode}
      onValueChange={(value) => {
        const chosen = themeModeSchema.safeParse(value);
        if (chosen.success) {
          onChange(chosen.data);
        }
      }}
    >
      {MODES.map((option) => (
        <RadioGroupItem key={option.mode} value={option.mode} variant="segment">
          {option.label}
        </RadioGroupItem>
      ))}
    </RadioGroup>
  );
}
