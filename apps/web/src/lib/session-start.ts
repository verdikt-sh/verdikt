import { orpc } from "~/lib/host";

export function startWithoutItsPage(sessionId: string): void {
  orpc.session.start.call({ sessionId }).catch(() => undefined);
}
