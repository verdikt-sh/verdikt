import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";

type StepCardProps = {
  label?: string | undefined;
  icon: LucideIcon;
  title: string;
  description?: string | undefined;
  notify: ReactNode;
  buttons: ReactNode;
  children?: ReactNode;
};

export function StepCard({
  label,
  icon: Icon,
  title,
  description,
  notify,
  buttons,
  children,
}: StepCardProps) {
  return (
    <div className="flex min-h-0 shrink flex-col items-center border-b px-4 py-6">
      <Card
        role={label === undefined ? undefined : "group"}
        aria-label={label}
        lift="raised"
        className="w-full max-w-xl"
      >
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto">
          <CardHeader>
            <CardTitle>
              <span className="flex items-start gap-2">
                <Icon
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-warning"
                />
                <span className="min-w-0 wrap-anywhere">{title}</span>
              </span>
            </CardTitle>
            {description === undefined ? null : (
              <CardDescription>{description}</CardDescription>
            )}
          </CardHeader>
          {children === undefined ? null : (
            <CardContent className="flex flex-col gap-3 pb-1">
              {children}
            </CardContent>
          )}
        </div>
        <CardFooter className="shrink-0 flex-wrap gap-2">
          {notify}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-1.5">
            {buttons}
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}
