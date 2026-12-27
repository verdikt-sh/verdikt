import type { QueryClient, QueryKey } from "@tanstack/react-query";

export async function rereadEvenIfPreloading(
  queryClient: QueryClient,
  queryKey: QueryKey,
): Promise<void> {
  await queryClient.cancelQueries({ queryKey, type: "inactive" });
  await queryClient.invalidateQueries({ queryKey });
}
