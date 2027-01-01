import type { RunnerPlace } from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import type { StorageScope } from "@repo/sdk";

export interface ScopeAsked {
  readonly organization: string | null;
  readonly personal: boolean;
  readonly help: string;
}

export async function storageScopeOf(
  at: RunnerPlace,
  { organization, personal, help }: ScopeAsked,
): Promise<{ scope: StorageScope; title: string }> {
  if (personal) {
    if (organization !== null) {
      throw mistyped("Say one of --personal and --organization.", help);
    }
    return { scope: "personal", title: "for Personal tasks" };
  }
  if (organization === null) {
    return { scope: "default", title: "by default" };
  }
  const { id, title } = await at.names.organization(organization);
  return { scope: id, title: `for ${title}` };
}
