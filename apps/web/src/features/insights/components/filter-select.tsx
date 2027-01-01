import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";

export type FilterChoice = { value: string; label: string };

type FilterSelectProps = {
  label: string;
  value: string;
  choices: readonly FilterChoice[];
  onChoose: (value: string) => void;
};

export function FilterSelect({
  label,
  value,
  choices,
  onChoose,
}: FilterSelectProps) {
  const shown = choices.find((choice) => choice.value === value)?.label ?? "";
  return (
    <Select value={value} onValueChange={onChoose}>
      <SelectTrigger
        size="sm"
        aria-label={`${label} ${shown}`}
        className="max-w-60"
      >
        <span className="text-muted-foreground">{label}</span>
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        {choices.map((choice) => (
          <SelectItem key={choice.value} value={choice.value}>
            {choice.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
