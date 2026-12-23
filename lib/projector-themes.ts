export const PROJECTOR_THEME_STORAGE_KEY = "sermonbridge-projector-theme";
export const PROJECTOR_FONT_STORAGE_KEY = "sermonbridge-projector-font";
export const PROJECTOR_FONT_SIZE_STORAGE_KEY = "sermonbridge-projector-font-size";
export const PROJECTOR_FONT_WEIGHT_STORAGE_KEY = "sermonbridge-projector-font-weight";

const marcellusFontFamily = "var(--font-projector-marcellus), Georgia, 'Times New Roman', serif";

export const PROJECTOR_FONTS = [
  { id: "theme", name: "Theme default", category: "Matches the selected theme", fontFamily: null },
  { id: "lucida", name: "Marcellus", category: "Roman serif", fontFamily: "var(--font-projector-marcellus)" },
  { id: "georgia", name: "Cinzel", category: "Classical inscription", fontFamily: "var(--font-projector-cinzel)" },
  { id: "palatino", name: "Lora", category: "Elegant reading serif", fontFamily: "var(--font-projector-lora)" },
  { id: "cambria", name: "Spectral", category: "Scripture serif", fontFamily: "var(--font-projector-spectral)" },
  { id: "baskerville", name: "Merriweather", category: "Readable book serif", fontFamily: "var(--font-projector-merriweather)" },
  { id: "garamond", name: "Cardo", category: "Literary book serif", fontFamily: "var(--font-projector-cardo)" },
  { id: "bodoni", name: "Cinzel Decorative", category: "Ornate display serif", fontFamily: "var(--font-projector-cinzel-decorative)" },
  { id: "segoe", name: "Manrope", category: "Clean modern sans", fontFamily: "var(--font-projector-manrope)" },
  { id: "trebuchet", name: "Montserrat", category: "Geometric sans", fontFamily: "var(--font-projector-montserrat)" },
  { id: "century", name: "Poppins", category: "Friendly rounded sans", fontFamily: "var(--font-projector-poppins)" },
  { id: "franklin", name: "Outfit", category: "Contemporary sans", fontFamily: "var(--font-projector-outfit)" },
  { id: "tahoma", name: "Allura", category: "Elegant script", fontFamily: "var(--font-projector-allura)" },
  { id: "arial", name: "Parisienne", category: "Flourished script", fontFamily: "var(--font-projector-parisienne)" },
] as const;

export type ProjectorFontId = (typeof PROJECTOR_FONTS)[number]["id"];

export const DEFAULT_PROJECTOR_FONT: ProjectorFontId = "lucida";
export const DEFAULT_PROJECTOR_FONT_SIZE = 100;
export const MIN_PROJECTOR_FONT_SIZE = 75;
export const MAX_PROJECTOR_FONT_SIZE = 150;
export const PROJECTOR_FONT_SIZE_STEP = 5;
export const PROJECTOR_FONT_WEIGHT_OPTIONS = [
  { value: 300, label: "Light" },
  { value: 400, label: "Regular" },
  { value: 500, label: "Medium" },
  { value: 600, label: "Semibold" },
  { value: 700, label: "Bold" },
  { value: 800, label: "Extra bold" },
  { value: 900, label: "Black" },
] as const;

export type ProjectorFontWeight = (typeof PROJECTOR_FONT_WEIGHT_OPTIONS)[number]["value"];

export const DEFAULT_PROJECTOR_FONT_WEIGHT: ProjectorFontWeight = 600;

export type ProjectorTypography = {
  fontId: ProjectorFontId;
  fontSize: number;
  fontWeight: ProjectorFontWeight;
};

export function isProjectorFontId(value: unknown): value is ProjectorFontId {
  return PROJECTOR_FONTS.some((font) => font.id === value);
}

export function isProjectorFontSize(value: unknown): value is number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= MIN_PROJECTOR_FONT_SIZE &&
    value <= MAX_PROJECTOR_FONT_SIZE &&
    (value - MIN_PROJECTOR_FONT_SIZE) % PROJECTOR_FONT_SIZE_STEP === 0;
}

export function isProjectorFontWeight(value: unknown): value is ProjectorFontWeight {
  return PROJECTOR_FONT_WEIGHT_OPTIONS.some((option) => option.value === value);
}

export function isProjectorTypography(value: unknown): value is ProjectorTypography {
  if (!value || typeof value !== "object") return false;
  const typography = value as Record<string, unknown>;
  return isProjectorFontId(typography.fontId) &&
    isProjectorFontSize(typography.fontSize) &&
    isProjectorFontWeight(typography.fontWeight);
}

export const PROJECTOR_THEMES = [
  {
    id: "cathedral",
    name: "Cathedral",
    description: "Forest green and warm brass",
    background: "#0c1c16",
    foreground: "#fffaf0",
    muted: "#b1beb4",
    accent: "#d5b879",
    line: "rgba(213, 184, 121, 0.34)",
    fontFamily: marcellusFontFamily,
  },
  {
    id: "linen",
    name: "Linen",
    description: "Warm paper and deep green",
    background: "#f3eee2",
    foreground: "#1d3329",
    muted: "#657268",
    accent: "#947545",
    line: "rgba(87, 105, 88, 0.28)",
    fontFamily: marcellusFontFamily,
  },
  {
    id: "modern",
    name: "Modern",
    description: "Midnight blue and cool mint",
    background: "#101a2b",
    foreground: "#f5f8ff",
    muted: "#aebbd0",
    accent: "#83d8c2",
    line: "rgba(131, 216, 194, 0.32)",
    fontFamily: marcellusFontFamily,
  },
  {
    id: "evening",
    name: "Evening",
    description: "Plum shadows and rose gold",
    background: "#201a29",
    foreground: "#fff8f4",
    muted: "#c5b6c2",
    accent: "#e5b292",
    line: "rgba(229, 178, 146, 0.34)",
    fontFamily: marcellusFontFamily,
  },
  {
    id: "aurora",
    name: "Living Aurora",
    description: "Northern lights over a midnight sky",
    background: "#071923",
    foreground: "#f4fbf8",
    muted: "#a7c0ba",
    accent: "#8ce8ce",
    line: "rgba(140, 232, 206, 0.3)",
    fontFamily: marcellusFontFamily,
  },
  {
    id: "ocean",
    name: "Still Waters",
    description: "Deep ocean blues with flowing light",
    background: "#071a27",
    foreground: "#f1f8ff",
    muted: "#a9bdca",
    accent: "#82d8e8",
    line: "rgba(130, 216, 232, 0.3)",
    fontFamily: marcellusFontFamily,
  },
  {
    id: "sunrise",
    name: "First Light",
    description: "A radiant dawn in amber and rose",
    background: "#211923",
    foreground: "#fff8f1",
    muted: "#c5b4ac",
    accent: "#f2c17d",
    line: "rgba(242, 193, 125, 0.32)",
    fontFamily: marcellusFontFamily,
  },
  {
    id: "constellation",
    name: "Heavens",
    description: "Quiet stars across a celestial blue",
    background: "#090e24",
    foreground: "#f5f5ff",
    muted: "#b2b8d2",
    accent: "#c9b8ff",
    line: "rgba(201, 184, 255, 0.32)",
    fontFamily: marcellusFontFamily,
  },
  {
    id: "flame",
    name: "Sacred Flame",
    description: "Warm firelight and rich burgundy",
    background: "#21110f",
    foreground: "#fff7ef",
    muted: "#cbb4a8",
    accent: "#ffc27d",
    line: "rgba(255, 194, 125, 0.32)",
    fontFamily: marcellusFontFamily,
  },
  {
    id: "stainedglass",
    name: "Sanctuary Glass",
    description: "Jewel-toned light in a cathedral rose",
    background: "#101823",
    foreground: "#fffaf2",
    muted: "#c0bdba",
    accent: "#f0c77c",
    line: "rgba(240, 199, 124, 0.32)",
    fontFamily: marcellusFontFamily,
  },
  {
    id: "desert",
    name: "Desert Dawn",
    description: "Sculpted dunes beneath a copper sun",
    background: "#211914",
    foreground: "#fff8ef",
    muted: "#c5b3a0",
    accent: "#edbd82",
    line: "rgba(237, 189, 130, 0.3)",
    fontFamily: marcellusFontFamily,
  },
  {
    id: "garden",
    name: "Garden of Light",
    description: "Soft emerald leaves and drifting light",
    background: "#0d1d19",
    foreground: "#f6fff8",
    muted: "#b1c6b8",
    accent: "#a9e3ad",
    line: "rgba(169, 227, 173, 0.3)",
    fontFamily: marcellusFontFamily,
  },
  {
    id: "celestial-crown",
    name: "Celestial Crown",
    description: "A rotating crown of golden light",
    background: "#120d20",
    foreground: "#fff9e9",
    muted: "#c9bdd2",
    accent: "#ffc45f",
    line: "rgba(255, 196, 95, 0.34)",
    fontFamily: marcellusFontFamily,
  },
  {
    id: "living-river",
    name: "Living River",
    description: "A flowing current of luminous blue-gold energy",
    background: "#06161d",
    foreground: "#f5ffff",
    muted: "#a8c6c9",
    accent: "#78e8df",
    line: "rgba(120, 232, 223, 0.34)",
    fontFamily: marcellusFontFamily,
  },
  {
    id: "sanctuary",
    name: "Sanctuary",
    description: "Sacred pillars and warm architectural light",
    background: "#19120d",
    foreground: "#fff8e9",
    muted: "#c5b9a7",
    accent: "#e5b86f",
    line: "rgba(229, 184, 111, 0.34)",
    fontFamily: marcellusFontFamily,
  },
] as const;

export type ProjectorThemeId = (typeof PROJECTOR_THEMES)[number]["id"];

export const DEFAULT_PROJECTOR_THEME: ProjectorThemeId = "cathedral";

export function isProjectorThemeId(value: unknown): value is ProjectorThemeId {
  return PROJECTOR_THEMES.some((theme) => theme.id === value);
}
