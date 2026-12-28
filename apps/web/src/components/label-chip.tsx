import { type Label, labelText } from "@repo/sdk/label";
import type { ComponentProps } from "react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";

type LabelChipProps = Omit<ComponentProps<"button">, "children"> & {
  label: Label;
  readOnly?: boolean | undefined;
};

export function LabelFace({ label: { key, value } }: { label: Label }) {
  return value === null ? (
    <span className="truncate">{key}</span>
  ) : (
    <span className="flex min-w-0 gap-1">
      <span className="max-w-24 shrink-0 truncate text-muted-foreground">
        {key}
      </span>
      <span className="truncate">{value}</span>
    </span>
  );
}

export function LabelChip({
  label,
  readOnly = false,
  title = labelText(label),
  ...props
}: LabelChipProps) {
  const face = (
    <>
      <span className="sr-only">Label </span>
      <LabelFace label={label} />
    </>
  );
  return readOnly ? (
    <Badge variant="label" title={title}>
      {face}
    </Badge>
  ) : (
    <Button
      type="button"
      variant="output-chip"
      size="label-chip"
      title={title}
      {...props}
    >
      {face}
    </Button>
  );
}

export function FoundLaterChip({
  label,
  step,
}: {
  label: string;
  step: string;
}) {
  return (
    <Badge variant="found" title={`${label}, found by ${step}`}>
      <span className="sr-only">Label </span>
      <span className="flex min-w-0 gap-1">
        <span className="max-w-24 shrink-0 truncate">{label}</span>
        <span className="truncate">found by {step}</span>
      </span>
    </Badge>
  );
}
