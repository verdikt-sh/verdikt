import { useItemsOutOfReach } from "~/api/only-on-server.queries";
import { useSignedOutOrganisations } from "~/api/server.queries";
import { SignedOutBanner } from "~/features/signed-out/components/signed-out-banner";
import {
  useDismissedSignOuts,
  useDismissedSignOutsActions,
} from "~/features/signed-out/stores/dismissed-sign-outs";

export function SignedOutBannerContainer() {
  const counts = useItemsOutOfReach();
  const signedOut = useSignedOutOrganisations();
  const dismissed = useDismissedSignOuts();
  const { dismiss } = useDismissedSignOutsActions();
  const shown = counts.find(
    ({ orgId, count }) => dismissed[orgId] !== String(count),
  );

  return shown === undefined ? null : (
    <SignedOutBanner
      orgId={shown.orgId}
      organization={
        signedOut.find(({ orgId }) => orgId === shown.orgId)?.name ?? null
      }
      count={shown.count}
      onDismiss={() => {
        dismiss(shown.orgId, String(shown.count));
      }}
    />
  );
}
