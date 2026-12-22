import { CircleAlert, CloudOff } from "lucide-react";
import type { ReactNode } from "react";

type ErrorLineProps = { id: string; text: ReactNode; offline?: boolean };

export function ErrorLine({ id, text, offline = false }: ErrorLineProps) {
  const Icon = offline ? CloudOff : CircleAlert;
  return (
    <p
      id={id}
      role="alert"
      className="flex items-start gap-1.5 text-field-error text-destructive"
    >
      <Icon aria-hidden="true" className="mt-px size-3.5 shrink-0" />
      <span>{text}</span>
    </p>
  );
}
