export type FirstScreen = {
  packages: Readonly<Record<string, string>>;
  ui: Readonly<Record<string, string>>;
};

export const FIRST_SCREEN: FirstScreen = {
  packages: {
    "@orpc/client": "the client every call to the host goes through",
    "@orpc/tanstack-query":
      "the query options of each procedure, which every read uses",
    "@tanstack/react-query":
      "the cache every screen reads the host's data from",
    "@tanstack/react-router": "the router, which picks the screen to draw",
    "@tanstack/react-virtual":
      "the task tree of the sidebar mounts only its rows on screen",
    "class-variance-authority":
      "the variants of the design system's button, badge and banner",
    cn: "merges the class names of every component",
    "lucide-react": "the icons of the sidebar and the header",
    "radix-ui":
      "the Slot of the button; every other primitive comes with its own components/ui file, listed below",
    react: "draws the page",
    "react-dom": "draws the page",
    "react-resizable-panels":
      "the split between the sidebar, the screen and the right panel",
    zustand: "the stores of the panels, the open tabs and the session statuses",
  },
  ui: {
    "badge.tsx": "the marks of a run waiting in the sidebar",
    "banner.tsx": "the banners above every screen, such as a lost host",
    "button.tsx": "the sidebar and the header hold buttons",
    "card.tsx":
      "the not-found and error screens, which must show when code cannot load",
    "input.tsx": "the title of a sidebar row, edited in place",
    "kbd.tsx": "the shortcuts written beside the actions of the frame",
    "resizable.tsx":
      "the split between the sidebar, the screen and the right panel",
    "tooltip.tsx": "the tooltip's trigger; its host loads apart",
    "warning-dot.tsx": "the storage banner above every screen",
  },
};
