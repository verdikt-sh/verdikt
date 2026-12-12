const openers = new Set<() => void>();

export function offerToOpenFiles(open: () => void): () => void {
  openers.add(open);
  return () => {
    openers.delete(open);
  };
}

export function openFiles(): boolean {
  for (const open of openers) open();
  return openers.size > 0;
}
