import { Link } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";

import { BannerPortal } from "~/components/app-shell/banner-slot";
import { Banner } from "~/components/ui/banner";
import { WarningDot } from "~/components/ui/warning-dot";
import { formatCounted } from "~/lib/format";
import { messageOf } from "~/lib/messages";

const ITEMS = { one: "item is", other: "items are" };

type SignedOutBannerProps = {
  orgId: string;
  organization: string | null;
  count: number;
  onDismiss: () => void;
};

function signInTo(orgId: string): (label: ReactNode) => ReactElement {
  return (label) => (
    <Link to="/settings/organization/connect" search={{ to: orgId }}>
      {label}
    </Link>
  );
}

export function SignedOutBanner({
  orgId,
  organization,
  count,
  onDismiss,
}: SignedOutBannerProps) {
  const isOne = count === 1;
  const { text, detail } = messageOf("DEVICE_STORAGE.SIGNED_OUT", {
    items: formatCounted(count, ITEMS),
    organization: organization ?? "an organization",
    them: isOne ? "it" : "them",
    they: isOne ? "it" : "they",
  });
  return (
    <BannerPortal>
      <div className="shrink-0 px-4 py-3">
        <Banner
          tone="warning"
          role="status"
          edge="around"
          icon={<WarningDot />}
          title={text}
          detail={detail}
          actions={[
            { label: "Sign in", link: signInTo(orgId) },
            { label: "Dismiss", onClick: onDismiss },
          ]}
        />
      </div>
    </BannerPortal>
  );
}
