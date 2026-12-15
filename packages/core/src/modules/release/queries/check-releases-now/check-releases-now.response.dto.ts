export interface CheckReleasesNowResponseDto {
  status: "newer" | "current" | "unread" | "unchecked";
  release: { version: string; url: string } | null;
}
