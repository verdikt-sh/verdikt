export type Hue =
  | "red"
  | "orange"
  | "yellow"
  | "green"
  | "cyan"
  | "blue"
  | "purple";

type SyntaxInk =
  | "comment"
  | "string"
  | "number"
  | "keyword"
  | "function"
  | "type"
  | "property"
  | "tag";

export type AnsiHue = Exclude<Hue, "orange">;

export type ThemeSeedInput = {
  id: string;
  label: string;
  mode: "light" | "dark";
  background: string;
  foreground: string;
  brand: string;
  brandForeground?: string;
  sidebar?: string;
  card?: string;
  code?: string;
  hues?: Partial<Record<Hue, string>>;
  syntax?: Partial<Record<SyntaxInk, string>>;
  ansi: Record<AnsiHue, string>;
  mixes?: Readonly<Record<string, number>>;
  tokens?: Readonly<Record<string, string>>;
};
