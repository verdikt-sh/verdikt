import type { Card } from "@repo/sdk";

type Activity = NonNullable<Card["activity"]>;

export function activityDoing(activity: Activity | null): string {
  if (activity === null) {
    return "-";
  }
  if (activity.needsInput > 0) {
    return "needs its owner";
  }
  if (activity.failed > 0) {
    return "failed";
  }
  return activity.working > 0 ? "working" : "idle";
}

export function activityFlow(activity: Activity | null): string | null {
  const flow = activity?.flow ?? null;
  if (flow === null) {
    return null;
  }
  const step = flow.step === null ? "" : `, ${flow.step}`;
  return `${flow.name ?? "a personal flow"}${step} (${String(Math.min(flow.index + 1, flow.count))}/${String(flow.count)})`;
}
