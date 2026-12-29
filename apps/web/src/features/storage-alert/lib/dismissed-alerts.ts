export function isDismissed(
  since: string,
  dismissed: string | undefined,
): boolean {
  return dismissed !== undefined && Date.parse(dismissed) >= Date.parse(since);
}
