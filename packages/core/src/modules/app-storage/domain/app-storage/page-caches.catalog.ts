export const PAGE_CACHES = ["files", "code", "shaders"] as const;

export type PageCache = (typeof PAGE_CACHES)[number];
