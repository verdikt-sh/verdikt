import { Link } from "@tanstack/react-router";

import { buttonVariants } from "~/components/ui/button";
import { toolSearchIn } from "~/lib/tool-ref";

export function ReviewToolLink({ name }: { name: string }) {
  return (
    <Link
      to="/flows/tools/$"
      params={{ _splat: name }}
      search={toolSearchIn(null)}
      aria-label={`Review ${name}`}
      className={buttonVariants({ size: "sm" })}
    >
      Review
    </Link>
  );
}
