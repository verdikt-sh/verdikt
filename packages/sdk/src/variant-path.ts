export const VARIANT_RUNS_FOLDER = ".verdikt/runs";

export const VARIANT_START_FOLDER = "start";

const RUNS = `${VARIANT_RUNS_FOLDER}/`;

interface VariantStepDir {
  key: string;
  folder: string;
}

export interface VariantDir extends VariantStepDir {
  slug: string;
}

export interface VariantPath extends VariantDir {
  step: string;
  file: string | null;
}

export interface VariantFilePath extends VariantDir {
  file: string;
}

export function variantStepDirOf({ key, folder }: VariantStepDir): string {
  return `${VARIANT_RUNS_FOLDER}/${key}/${folder}`;
}

export function variantDirOf(dir: VariantDir): string {
  return `${variantStepDirOf(dir)}/${dir.slug}`;
}

export function absoluteVariantDirOf(
  worktree: string,
  dir: VariantDir,
): string {
  return `${worktree}/${variantDirOf(dir)}`;
}

export function isPathSegment(segment: string): boolean {
  return (
    segment !== "" &&
    segment !== "." &&
    segment !== ".." &&
    !segment.includes("/")
  );
}

export function namesAVariant({ key, folder, slug }: VariantDir): boolean {
  return (
    slug !== VARIANT_START_FOLDER && [key, folder, slug].every(isPathSegment)
  );
}

export function variantPathOf(path: string): VariantPath | null {
  if (!path.startsWith(RUNS)) return null;
  const [key = "", folder = "", slug = "", ...rest] = path
    .slice(RUNS.length)
    .split("/");
  if (rest.length === 0 || !namesAVariant({ key, folder, slug })) return null;
  const file = rest.join("/");
  if (file !== "" && !rest.every(isPathSegment)) return null;
  return {
    key,
    folder,
    slug,
    step: variantStepDirOf({ key, folder }),
    file: file === "" ? null : file,
  };
}

export function variantDirIn(dir: string): VariantDir | null {
  const place = variantPathOf(dir.endsWith("/") ? dir : `${dir}/`);
  return place?.file === null
    ? { key: place.key, folder: place.folder, slug: place.slug }
    : null;
}

export function variantFileIn(path: string): VariantFilePath | null {
  const place = variantPathOf(path);
  const file = place?.file ?? null;
  return place === null || file === null
    ? null
    : { key: place.key, folder: place.folder, slug: place.slug, file };
}

export function isVariantDir(path: string): boolean {
  return variantPathOf(path)?.file === null;
}

export function withVariant(path: string, slug: string): string | null {
  const place = variantPathOf(path);
  return place === null ? null : `${place.step}/${slug}/${place.file ?? ""}`;
}
