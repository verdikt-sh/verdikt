export function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function scriptFileName(script: { file: string }): string {
  return fileNameOf(script.file);
}
