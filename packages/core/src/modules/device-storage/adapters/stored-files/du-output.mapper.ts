const BLOCK_BYTES = 1024;

const SIZE = /(\d+)\t/uy;

export function duSizesAmong(
  output: string,
  asked: ReadonlySet<string>,
): Map<string, number> {
  return new Map(
    output.split("\n").flatMap((line): [string, number][] => {
      const tab = line.indexOf("\t");
      const path = line.slice(tab + 1);
      return tab > 0 && asked.has(path)
        ? [[path, Number(line.slice(0, tab)) * BLOCK_BYTES]]
        : [];
    }),
  );
}

export function duSizes(
  output: string,
  asked: readonly string[],
): Map<string, number> {
  const sizes = new Map<string, number>();
  let at = 0;
  for (const path of asked) {
    SIZE.lastIndex = at;
    const size = SIZE.exec(output);
    if (size === null) {
      break;
    }
    const end = SIZE.lastIndex + path.length;
    if (output.startsWith(`${path}\n`, SIZE.lastIndex)) {
      sizes.set(path, Number(size[1]) * BLOCK_BYTES);
      at = end + 1;
    }
  }
  return sizes;
}
