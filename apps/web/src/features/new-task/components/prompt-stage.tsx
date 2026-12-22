import { Stage } from "~/components/ui/stage";
import { cn } from "~/lib/cn";

type PromptStageProps = {
  header: React.ReactNode;
  children: React.ReactNode;
  wide?: boolean;
};

export function PromptStage({ header, children, wide }: PromptStageProps) {
  return (
    <Stage>
      <div className="px-8">
        <div
          className={cn(
            "mx-auto w-full",
            wide === true ? "max-w-5xl" : "max-w-170",
          )}
        >
          <div className="text-center">{header}</div>
          {children}
        </div>
      </div>
    </Stage>
  );
}
