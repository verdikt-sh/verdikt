import { variantPathOf, withVariant } from "@repo/sdk/variant-path";
import { Columns2 } from "lucide-react";

import { useStepVariants, useVariantCompare } from "~/api/variant.queries";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { VariantDot } from "~/components/variant-dot";
import { differsOf } from "~/features/reader/lib/diff-side";
import { fileName } from "~/features/reader/lib/file-path";
import {
  type StepVariant,
  stepVariantsOf,
} from "~/features/reader/lib/variant-path";

type VariantSelectProps = {
  taskId: string;
  path: string;
  compare: string | null;
  onSwap: (from: string, to: string) => void;
  onCompare: (slug: string | null) => void;
};

function Differs({
  taskId,
  path,
  slug,
}: {
  taskId: string;
  path: string;
  slug: string;
}) {
  const compared = useVariantCompare({
    taskId,
    left: path,
    right: withVariant(path, slug) ?? path,
  });
  return compared.data === null ? null : (
    <span className="ml-auto text-detail-muted tabular-nums">
      {differsOf(compared.data)}
    </span>
  );
}

function CompareMenu({
  taskId,
  path,
  shown,
  others,
  compare,
  onCompare,
}: {
  taskId: string;
  path: string;
  shown: string;
  others: readonly StepVariant[];
  compare: string | null;
  onCompare: (slug: string | null) => void;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost-toggle"
          size="sm"
          aria-pressed={compare !== null}
        >
          <Columns2 aria-hidden="true" />
          Compare
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>
          {`Compare ${fileName(path)} of ${shown} with`}
        </DropdownMenuLabel>
        {others.map((variant) => (
          <DropdownMenuItem
            key={variant.slug}
            onSelect={() => {
              onCompare(variant.slug);
            }}
          >
            <VariantDot colour={variant.colour} />
            {variant.label}
            <Differs taskId={taskId} path={path} slug={variant.slug} />
          </DropdownMenuItem>
        ))}
        {compare !== null && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                onCompare(null);
              }}
            >
              Stop comparing
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function VariantPicker({
  taskId,
  path,
  compare,
  onSwap,
  onCompare,
}: VariantSelectProps) {
  const variants = stepVariantsOf(path, useStepVariants(taskId));
  const shown = variantPathOf(path)?.slug ?? null;
  const others = variants.filter((variant) => variant.slug !== shown);
  if (shown === null || others.length === 0) return null;
  return (
    <>
      <Select
        value={shown}
        onValueChange={(slug) => {
          const to = withVariant(path, slug);
          if (to !== null && to !== path) onSwap(path, to);
        }}
      >
        <SelectTrigger size="sm" aria-label="Variant" className="max-w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" align="end">
          {variants.map((variant) => (
            <SelectItem key={variant.slug} value={variant.slug}>
              <VariantDot colour={variant.colour} />
              {variant.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <CompareMenu
        taskId={taskId}
        path={path}
        shown={
          variants.find((variant) => variant.slug === shown)?.label ?? shown
        }
        others={others}
        compare={compare}
        onCompare={onCompare}
      />
    </>
  );
}

export function VariantSelect(props: VariantSelectProps) {
  return variantPathOf(props.path) === null ? null : (
    <VariantPicker {...props} />
  );
}
