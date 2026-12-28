import { type RefObject, useEffect, useRef } from "react";

import {
  useCommentViewActions,
  useIsPointedComment,
} from "~/hooks/use-comment-view";

const POINTED_FOR_MS = 2000;

export function usePointedComment(
  docKey: string,
  commentId: string,
): { ref: RefObject<HTMLDivElement | null>; pointed: boolean } {
  const ref = useRef<HTMLDivElement>(null);
  const pointed = useIsPointedComment(docKey, commentId);
  const { pointedOut } = useCommentViewActions();
  useEffect(() => {
    if (!pointed) return undefined;
    const frame = requestAnimationFrame(() => {
      ref.current?.scrollIntoView({ block: "center" });
    });
    const timer = setTimeout(() => {
      pointedOut(docKey);
    }, POINTED_FOR_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [pointed, pointedOut, docKey]);
  return { ref, pointed };
}
