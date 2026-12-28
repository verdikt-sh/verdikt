export interface DocumentAddress {
  readonly server: string;
  readonly taskId: string;
  readonly path: string;
}

export const MAX_SERVER_PAGE_URL_LENGTH = 2048;

export function buildDocUrl({
  server,
  taskId,
  path,
}: DocumentAddress): string | null {
  const page = path.split("/").map(encodeURIComponent).join("/");
  const url = `${server}/d/${encodeURIComponent(taskId)}/${page}`;
  return url.length > MAX_SERVER_PAGE_URL_LENGTH ? null : url;
}
