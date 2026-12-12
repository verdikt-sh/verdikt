import type {
  OpenInApp,
  OpenInCatalog,
} from "@repo/core/modules/open-in/domain/open-in/open-in.types";

export const OPEN_IN_CATALOG = Symbol("OPEN_IN_CATALOG");

const FINDER_ID = "finder";

export const DEFAULT_APP: OpenInApp = {
  id: "default-app",
  name: "the default app",
  kind: "finder",
  bundleId: null,
  command: null,
};

function bundled(
  app: Pick<OpenInApp, "id" | "name" | "kind">,
  bundleId: string,
): OpenInApp {
  return { ...app, bundleId, command: null };
}

function commanded(
  app: Pick<OpenInApp, "id" | "name" | "kind">,
  command: string,
): OpenInApp {
  return { ...app, bundleId: null, command };
}

const FINDER = bundled(
  { id: FINDER_ID, name: "Finder", kind: "finder" },
  "com.apple.finder",
);

export const MACOS_CATALOG: OpenInCatalog = {
  apps: [
    bundled({ id: "zed", name: "Zed", kind: "editor" }, "dev.zed.Zed"),
    bundled(
      { id: "cursor", name: "Cursor", kind: "editor" },
      "com.todesktop.230313mzl4w4u92",
    ),
    bundled(
      { id: "vscode", name: "Visual Studio Code", kind: "editor" },
      "com.microsoft.VSCode",
    ),
    bundled(
      { id: "intellij", name: "IntelliJ IDEA", kind: "editor" },
      "com.jetbrains.intellij",
    ),
    bundled(
      { id: "webstorm", name: "WebStorm", kind: "editor" },
      "com.jetbrains.WebStorm",
    ),
    FINDER,
    bundled(
      { id: "terminal", name: "Terminal", kind: "terminal" },
      "com.apple.Terminal",
    ),
    bundled(
      { id: "iterm2", name: "iTerm2", kind: "terminal" },
      "com.googlecode.iterm2",
    ),
    bundled(
      { id: "ghostty", name: "Ghostty", kind: "terminal" },
      "com.mitchellh.ghostty",
    ),
  ],
  fileManager: FINDER,
  reveal: "select",
};

const FILES: OpenInApp = {
  id: FINDER_ID,
  name: "Files",
  kind: "finder",
  bundleId: null,
  command: null,
};

export const LINUX_CATALOG: OpenInCatalog = {
  apps: [
    commanded({ id: "zed", name: "Zed", kind: "editor" }, "zed {path}"),
    commanded(
      { id: "cursor", name: "Cursor", kind: "editor" },
      "cursor {path}",
    ),
    commanded(
      { id: "vscode", name: "Visual Studio Code", kind: "editor" },
      "code {path}",
    ),
    commanded(
      { id: "intellij", name: "IntelliJ IDEA", kind: "editor" },
      "idea {path}",
    ),
    commanded(
      { id: "webstorm", name: "WebStorm", kind: "editor" },
      "webstorm {path}",
    ),
    FILES,
    commanded(
      { id: "terminal", name: "Terminal", kind: "terminal" },
      "ptyxis --new-window --working-directory={path}",
    ),
    commanded(
      { id: "gnome-terminal", name: "GNOME Terminal", kind: "terminal" },
      "gnome-terminal --working-directory={path}",
    ),
    commanded(
      { id: "konsole", name: "Konsole", kind: "terminal" },
      "konsole --workdir {path}",
    ),
    commanded(
      { id: "ghostty", name: "Ghostty", kind: "terminal" },
      "ghostty --working-directory={path}",
    ),
    commanded(
      { id: "kitty", name: "kitty", kind: "terminal" },
      "kitty --directory {path}",
    ),
    commanded(
      { id: "alacritty", name: "Alacritty", kind: "terminal" },
      "alacritty --working-directory {path}",
    ),
    commanded(
      { id: "wezterm", name: "WezTerm", kind: "terminal" },
      "wezterm start --cwd {path}",
    ),
  ],
  fileManager: FILES,
  reveal: "folder",
};
