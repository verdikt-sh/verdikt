import { ACTIVITY_PREFIX } from "@repo/sdk/electron-bridge";

type Activity = {
  kind: "screen" | "action" | "shortcut" | "command";
  name: string;
};

const COMMAND_NAMED_BY_VERDIKT =
  /^(?:(?:page|create|action|document|report):[a-z/-]+|link)$/u;

export function trackActivity({ kind, name }: Activity): void {
  console.info(`${ACTIVITY_PREFIX}${JSON.stringify({ kind, name })}`);
}

export function trackScreen(routePattern: string | undefined): void {
  if (routePattern !== undefined) {
    trackActivity({ kind: "screen", name: routePattern });
  }
}

export function trackAction(mutationKey: readonly unknown[] | undefined): void {
  const path: unknown = mutationKey?.[0];
  if (Array.isArray(path)) {
    trackActivity({ kind: "action", name: path.join(".") });
  }
}

export function trackCommand(id: string): void {
  trackActivity({
    kind: "command",
    name: COMMAND_NAMED_BY_VERDIKT.test(id) ? id : id.replace(/:.*$/su, ""),
  });
}
