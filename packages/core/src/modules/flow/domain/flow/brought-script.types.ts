export interface BroughtScript {
  path: string;
  fingerprint: string;
}

export interface BroughtToolFile extends BroughtScript {
  content: string;
}

export function isToolFile(
  brought: BroughtScript | BroughtToolFile,
): brought is BroughtToolFile {
  return "content" in brought;
}
