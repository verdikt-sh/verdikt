import { SecretsPage } from "~/features/settings/components/secrets-page";

export function OrganizationSecretsContainer({ orgId }: { orgId: string }) {
  return <SecretsPage space={{ space: orgId }} />;
}
