import { Stage } from "~/components/ui/stage";

type PromptStageProps = {
  header: React.ReactNode;
  children: React.ReactNode;
};

export function PromptStage({ header, children }: PromptStageProps) {
  return (
    <Stage>
      <div className="px-8">
        <div className="mx-auto w-full max-w-170">
          <div className="text-center">{header}</div>
          {children}
        </div>
      </div>
    </Stage>
  );
}
