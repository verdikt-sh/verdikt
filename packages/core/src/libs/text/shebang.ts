const SHEBANG = "#!";

export function hasShebang(content: string): boolean {
  return content.startsWith(SHEBANG);
}

export function shebangOf(content: string): string[] {
  const firstLine = content.split("\n", 1)[0] ?? "";
  if (!hasShebang(firstLine)) {
    return [];
  }
  return firstLine
    .slice(SHEBANG.length)
    .split(/[ \t\r]+/u)
    .filter((word) => word !== "");
}
