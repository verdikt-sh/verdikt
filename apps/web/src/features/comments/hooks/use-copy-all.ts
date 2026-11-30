import type { CommentSurface } from "~/components/app-shell/comment-surface";
import { useSurfaceThreads } from "~/features/comments/hooks/use-surface-threads";
import { copyForAgent } from "~/features/comments/lib/copy-for-agent";

export function useCopyAll(surface: CommentSurface): () => void {
  const { threads, outdatedIds } = useSurfaceThreads(surface);
  return () => {
    void copyForAgent({
      path: surface.path,
      threads,
      outdated: outdatedIds,
    });
  };
}
