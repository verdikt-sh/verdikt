const WEIGHT = /^q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/u;

function weightOf(parameters: string[]): number {
  const [parameter] = parameters;
  if (parameter === undefined) {
    return 1;
  }
  return Number(WEIGHT.exec(parameter)?.[1] ?? 0);
}

export function acceptsGzip(acceptEncoding: string | null): boolean {
  const weights = new Map(
    (acceptEncoding ?? "").split(",").map((entry) => {
      const [coding = "", ...parameters] = entry
        .toLowerCase()
        .split(";")
        .map((part) => part.trim());
      return [coding, weightOf(parameters)] as const;
    }),
  );
  const gzip =
    weights.get("gzip") ?? weights.get("x-gzip") ?? weights.get("*") ?? 0;
  return gzip > 0 && gzip >= (weights.get("identity") ?? 0);
}
