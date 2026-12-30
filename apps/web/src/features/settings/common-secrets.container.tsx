import { SecretsPage } from "~/features/settings/components/secrets-page";

const COMMON = { common: true } as const;

const OWN_SECRET_WINS =
  "Every organization, and Personal, reads these. A secret of its own with the same name wins.";

export function CommonSecretsContainer() {
  return <SecretsPage space={COMMON} note={OWN_SECRET_WINS} />;
}
