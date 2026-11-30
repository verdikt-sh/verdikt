import { createContext, use } from "react";

import type { AnchoredThread } from "~/lib/comment-anchor";

export type DocumentOwner = "me" | "member";

export type CommentSurface = {
  taskId: string;
  owner: DocumentOwner;
  path: string;
  key: string;
  view: "rendered" | "source";
  placed: ReadonlyMap<string, AnchoredThread | null> | null;
  under: HTMLElement | null;
  end: HTMLElement | null;
  menu: HTMLElement | null;
  closeMenu: () => void;
};

const CommentSurfaceContext = createContext<CommentSurface | null>(null);

export const CommentSurfaceProvider = CommentSurfaceContext.Provider;

export function useCommentSurface(): CommentSurface | null {
  return use(CommentSurfaceContext);
}
