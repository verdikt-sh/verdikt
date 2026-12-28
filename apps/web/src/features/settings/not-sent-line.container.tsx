import { NotSentLine } from "~/features/settings/components/not-sent-line";
import { useNotSent } from "~/hooks/use-not-sent";
import { notSentSaid, notSentTitle } from "~/lib/unsent-item";

export function NotSentLineContainer() {
  const notSent = useNotSent();
  return notSent === null ||
    (notSent.count === 0 && !notSent.trouble) ? null : (
    <NotSentLine title={notSentTitle(notSent)} said={notSentSaid(notSent)} />
  );
}
