import { Link } from "@tanstack/react-router";

import { UnsentLink } from "~/components/app-shell/unsent-link";
import {
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "~/components/ui/dropdown-menu";
import { UnsentKindIcon } from "~/components/unsent-kind-icon";
import type { MenuNotSent } from "~/features/sidebar/components/organisation-menu";
import { formatCount } from "~/lib/count";
import { formatWaitingHere, unsentLine } from "~/lib/unsent-item";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

const SHOWN = 3;

function Rows({ count, items }: Pick<MenuNotSent, "count" | "items">) {
  if (items === null) {
    return Array.from({ length: Math.min(count, SHOWN) }, (_row, index) => (
      <div key={index} aria-hidden="true" className="h-7" />
    ));
  }
  return items.slice(0, SHOWN).map((item) => (
    <DropdownMenuItem key={item.id} asChild>
      <UnsentLink item={item}>
        <UnsentKindIcon kind={item.kind} />
        <span className="min-w-0 flex-1 truncate">{unsentLine(item)}</span>
      </UnsentLink>
    </DropdownMenuItem>
  ));
}

export function NotSentSection({ count, asOne, items, failed }: MenuNotSent) {
  return (
    <>
      <DropdownMenuGroup aria-label={UNSENT_TEXTS.mark}>
        <DropdownMenuLabel>{UNSENT_TEXTS.mark}</DropdownMenuLabel>
        {!asOne && !failed && <Rows count={count} items={items} />}
        <DropdownMenuItem asChild variant="muted">
          <Link to="/settings/organization">
            {asOne
              ? formatWaitingHere(count)
              : count === 1
                ? "See why"
                : `See all ${formatCount(count)}`}
          </Link>
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
    </>
  );
}
