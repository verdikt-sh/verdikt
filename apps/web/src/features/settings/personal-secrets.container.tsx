import { SecretsPage } from "~/features/settings/components/secrets-page";

const PERSONAL = { space: null };

export function PersonalSecretsContainer() {
  return <SecretsPage space={PERSONAL} />;
}
