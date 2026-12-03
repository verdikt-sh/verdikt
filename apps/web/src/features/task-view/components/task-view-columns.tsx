export function TaskViewColumns({
  main,
  aside,
}: {
  main: React.ReactNode;
  aside: React.ReactNode;
}) {
  return (
    <div className="@container mt-7">
      <div className="grid grid-cols-1 gap-8 @min-[836px]:grid-cols-[minmax(0,1fr)_272px]">
        <div className="min-w-0 @min-[836px]:col-start-2 @min-[836px]:row-start-1">
          {aside}
        </div>
        <div className="min-w-0 @min-[836px]:col-start-1 @min-[836px]:row-start-1">
          {main}
        </div>
      </div>
    </div>
  );
}
