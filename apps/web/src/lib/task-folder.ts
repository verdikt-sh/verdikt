const IN_TASK_FOLDER = /^\.verdikt\/tasks\/[^/]+\/(?<rest>.+)$/u;

export function pathInTaskFolder(path: string): string | null {
  return IN_TASK_FOLDER.exec(path)?.groups?.rest ?? null;
}
