import type { VariantChanges } from "@repo/sdk/variant";
import { variantPathOf } from "@repo/sdk/variant-path";

import { useStepVariants, useVariantStep } from "~/api/variant.queries";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { VariantDot } from "~/components/variant-dot";
import {
  type StepVariant,
  stepVariantsOf,
} from "~/features/reader/lib/variant-path";

type VariantSelectProps = {
  taskId: string;
  path: string;
  onSwap: (from: string, to: string) => void;
};

type Document = { path: string; name: string | undefined };

function sameDocumentIn(
  { path, name }: Document,
  { artifacts }: VariantChanges,
): string | null {
  const file = variantPathOf(path)?.file;
  const same =
    artifacts.find((one) => variantPathOf(one.path)?.file === file) ??
    artifacts.find((one) => one.name === name);
  return same?.path ?? null;
}

function VariantPicker({
  taskId,
  path,
  step,
  slug,
  onSwap,
}: VariantSelectProps & { step: string; slug: string }) {
  const variants = stepVariantsOf(path, useStepVariants(taskId));
  const { data } = useVariantStep({ taskId, step });
  const name = data?.variants
    .flatMap(({ artifacts }) => artifacts)
    .find((one) => one.path === path)?.name;
  const offered = variants.flatMap(
    (
      variant,
    ): (StepVariant & {
      path: string;
    })[] => {
      if (variant.slug === slug) return [{ ...variant, path }];
      const changes = data?.variants.find((one) => one.slug === variant.slug);
      const to =
        changes === undefined ? null : sameDocumentIn({ path, name }, changes);
      return to === null ? [] : [{ ...variant, path: to }];
    },
  );
  if (!offered.some((variant) => variant.slug !== slug)) return null;
  return (
    <Select
      value={slug}
      onValueChange={(picked) => {
        const to = offered.find((variant) => variant.slug === picked)?.path;
        if (to !== undefined && to !== path) onSwap(path, to);
      }}
    >
      <SelectTrigger size="sm" aria-label="Variant" className="max-w-40">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="end">
        {offered.map((variant) => (
          <SelectItem key={variant.slug} value={variant.slug}>
            <VariantDot colour={variant.colour} />
            {variant.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function VariantSelect(props: VariantSelectProps) {
  const place = variantPathOf(props.path);
  return place === null ? null : (
    <VariantPicker {...props} step={place.step} slug={place.slug} />
  );
}
