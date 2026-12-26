export const VARIANT_RUNS_FOLDER = ".verdikt/runs";

export const VARIANT_START_FOLDER = "start";

const RUNS = `${VARIANT_RUNS_FOLDER}/`;

const FILED_FOLDER = "variants";

export const FIRST_RUN = "r1";

const LATER_RUN = "@";

const NUMBERED = /-\d+(?=(?:\.[^.]+)?$)/u;

const FILED_VARIANT = /^(?<slug>[^@]+)@(?<key>r\d+(?:-\d+)?)$/u;

const PLAYED_RUN = /^(?<key>r\d+)(?:-(?<restart>\d+))?$/u;

export const RUN_DOCUMENTS = "_run";

export interface FiledDocument {
  key: string | null;
  slug: string;
  file: string;
}

export interface PlayedRun {
  key: string;
  beforeRestart: number | null;
}

export interface VariantStepDir {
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

export function runNumberOf(key: string): number {
  return Number.parseInt(key.slice(1), 10) || 1;
}

export function playedRunKeyOf({ key, beforeRestart }: PlayedRun): string {
  return beforeRestart === null ? key : `${key}-${String(beforeRestart)}`;
}

export function playedRunIn(name: string): PlayedRun | null {
  const { key = null, restart = null } = PLAYED_RUN.exec(name)?.groups ?? {};
  return key === null
    ? null
    : { key, beforeRestart: restart === null ? null : Number(restart) };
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

export function variantStepIn(step: string): VariantStepDir | null {
  if (!step.startsWith(RUNS)) return null;
  const [key = "", folder = "", ...rest] = step.slice(RUNS.length).split("/");
  return rest.length === 0 && isPathSegment(key) && isPathSegment(folder)
    ? { key, folder }
    : null;
}

export function isVariantDir(path: string): boolean {
  return variantPathOf(path)?.file === null;
}

export function withVariant(path: string, slug: string): string | null {
  const place = variantPathOf(path);
  return place === null ? null : `${place.step}/${slug}/${place.file ?? ""}`;
}

export function variantDocumentsOf({
  key,
  slug,
}: Pick<VariantDir, "key" | "slug">): string {
  const variant = key === FIRST_RUN ? slug : `${slug}${LATER_RUN}${key}`;
  return `${FILED_FOLDER}/${variant}`;
}

export function runDocumentsOf(key: string): string {
  return `${FILED_FOLDER}/${RUN_DOCUMENTS}${LATER_RUN}${key}`;
}

export function withoutNumber(file: string): string {
  return file.replace(NUMBERED, "");
}

export function filedDocumentIn(name: string): FiledDocument | null {
  const [folder, variant = "", file = "", ...rest] = name.split("/");
  if (folder !== FILED_FOLDER || variant === "" || file === "") return null;
  if (rest.length > 0) return null;
  const { slug = variant, key = null } =
    FILED_VARIANT.exec(variant)?.groups ?? {};
  return { key, slug, file };
}
