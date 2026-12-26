type OrganisationTileProps = { name: string; size?: "sm" | "lg" };

const SIZE_CLASSES = {
  sm: "size-5 rounded-sm text-tile",
  lg: "size-11 rounded-[22%] text-tile-large",
} as const;

export function OrganisationTile({ name, size = "sm" }: OrganisationTileProps) {
  return (
    <span
      aria-hidden="true"
      data-slot="organisation-tile"
      className={`flex shrink-0 items-center justify-center bg-foreground text-background! ${SIZE_CLASSES[size]}`}
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}
