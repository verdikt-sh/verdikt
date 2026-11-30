import { useEffect, useState } from "react";

const COPIED_FOR = 1400;

export function useCopied(): { copied: boolean; markCopied: () => void } {
  const [copiedAt, setCopiedAt] = useState<number | null>(null);
  useEffect(() => {
    if (copiedAt === null) return;
    const timer = window.setTimeout(() => {
      setCopiedAt(null);
    }, COPIED_FOR);
    return () => {
      window.clearTimeout(timer);
    };
  }, [copiedAt]);
  return {
    copied: copiedAt !== null,
    markCopied: () => {
      setCopiedAt(performance.now());
    },
  };
}
