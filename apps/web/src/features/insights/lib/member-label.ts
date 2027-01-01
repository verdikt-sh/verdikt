const FORMER_MEMBER = "Former member";

export function memberLabel(name: string | null): string {
  return name ?? FORMER_MEMBER;
}
