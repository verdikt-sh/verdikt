const NOT_FOUND_STATUS = 404;

interface ErrorAnswer {
  status: number;
  alwaysServed: boolean;
  tunnelMarked: boolean;
  serverShaped: boolean;
}

export function notTheServer({
  status,
  alwaysServed,
  tunnelMarked,
  serverShaped,
}: ErrorAnswer): boolean {
  return (
    status === NOT_FOUND_STATUS &&
    (alwaysServed || tunnelMarked || !serverShaped)
  );
}
