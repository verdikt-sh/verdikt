export async function settledOrAborted(
  after: Promise<unknown> | null,
  signal: AbortSignal,
): Promise<void> {
  if (after === null || signal.aborted) {
    return;
  }
  const aborted = Promise.withResolvers<undefined>();
  const onAbort = (): void => {
    aborted.resolve(undefined);
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    await Promise.race([after.catch(() => undefined), aborted.promise]);
  } finally {
    signal.removeEventListener("abort", onAbort);
  }
}
