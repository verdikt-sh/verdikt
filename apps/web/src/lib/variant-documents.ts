import type { VariantArtifact, VariantChanges } from "@repo/sdk/variant";
import { variantPathOf } from "@repo/sdk/variant-path";

export type ShownDocument = { path: string; label: string };

export function producedSomething({
  files,
  artifacts,
}: Pick<VariantChanges, "files" | "artifacts">): boolean {
  return files.length + artifacts.length > 0;
}

export function shownDocumentsOf(
  artifacts: readonly VariantArtifact[],
): ShownDocument[] {
  return artifacts.map(({ name, path }) => {
    const twins = artifacts.filter((other) => other.name === name).length > 1;
    return {
      path,
      label: twins ? (variantPathOf(path)?.file ?? name) : name,
    };
  });
}
