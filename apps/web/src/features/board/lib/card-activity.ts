import type { TaskActivity } from "@repo/sdk";

export function showsActivity(
  activity: TaskActivity | null,
): activity is TaskActivity {
  return activity !== null && (activity.flow !== null || activity.sessions > 0);
}
