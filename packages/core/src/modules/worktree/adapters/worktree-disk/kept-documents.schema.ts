import { createHash } from "node:crypto";
import { isAbsolute, posix } from "node:path";

import type {
  KeptContents,
  PutBackFile,
} from "@repo/core/modules/worktree/adapters/worktree-disk/worktree-disk.port";
import { TASKS_FOLDER } from "@repo/core/modules/worktree/domain/worktree/worktree.types";
import { z } from "zod";

export const KEPT_MANIFEST = "manifest.json";
export const KEPT_FILES = "files";
export const STAGED_SUFFIX = ".tmp";
export const ASIDE_SUFFIX = ".old";
export const UNREAD_SUFFIX = ".unread";
export const TASKS_IGNORE = `${TASKS_FOLDER}/.gitignore`;
export const TASKS_PREFIX = `${TASKS_FOLDER}/`;
export const IGNORE_EVERYTHING = "*\n";

export const keptTaskIdSchema = z.string().regex(/^[\w-]+$/u);

export const keptPathSchema = z
  .string()
  .transform((path) => posix.normalize(path).replace(/\/+$/u, ""))
  .refine(
    (path) =>
      path !== "" &&
      path !== "." &&
      !path.includes("\0") &&
      !isAbsolute(path) &&
      path.split("/")[0] !== "..",
  );

export const keptManifestSchema = z.object({
  version: z.literal(1),
  paths: z.array(keptPathSchema),
});

const STAGED_DOCUMENT =
  /^\.verdikt-[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}\.tmp$/u;

export function stagedDocumentName(id: string): string {
  return `.verdikt-${id}${STAGED_SUFFIX}`;
}

export function isStagedDocument(name: string): boolean {
  return STAGED_DOCUMENT.test(name);
}

export type KeptManifest = z.infer<typeof keptManifestSchema>;

export function keptPathsOf(text: string): string[] | null {
  try {
    const parsed = keptManifestSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data.paths : null;
  } catch {
    return null;
  }
}

export function leftCopiesOf(
  taskId: string,
  names: Iterable<string>,
): { tmp: string[]; old: string[] } {
  const ours = [...names].filter((name) => name.startsWith(`${taskId}.`));
  return {
    tmp: ours.filter((name) => name.endsWith(STAGED_SUFFIX)),
    old: ours.filter((name) => name.endsWith(ASIDE_SUFFIX)),
  };
}

export function keptContentsOf(files: KeptContents["files"]): KeptContents {
  const sorted = files.toSorted((one, other) =>
    one.path < other.path ? -1 : 1,
  );
  const digest = createHash("sha256");
  for (const { path, hash } of sorted) {
    digest.update(`${path}\0${hash}\n`);
  }
  return { contents: digest.digest("hex"), files: sorted };
}

export function firstOfEachPath(files: readonly PutBackFile[]): PutBackFile[] {
  const seen = new Set<string>();
  return files.filter(({ path }) => {
    if (seen.has(path) || keptPathSchema.safeParse(path).data !== path) {
      return false;
    }
    seen.add(path);
    return true;
  });
}
