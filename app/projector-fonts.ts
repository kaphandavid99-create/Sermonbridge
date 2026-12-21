import {
  Allura,
  Cardo,
  Cinzel,
  Cinzel_Decorative,
  Lora,
  Manrope,
  Marcellus,
  Merriweather,
  Montserrat,
  Outfit,
  Parisienne,
  Poppins,
  Spectral,
} from "next/font/google";

const cinzel = Cinzel({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-projector-cinzel",
});
const lora = Lora({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-projector-lora",
});
const spectral = Spectral({
  weight: ["400", "700"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-projector-spectral",
});
const merriweather = Merriweather({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-projector-merriweather",
});
const cardo = Cardo({
  weight: ["400", "700"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-projector-cardo",
});
const cinzelDecorative = Cinzel_Decorative({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-projector-cinzel-decorative",
});
const marcellus = Marcellus({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  preload: true,
  variable: "--font-projector-marcellus",
});
const manrope = Manrope({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-projector-manrope",
});
const montserrat = Montserrat({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-projector-montserrat",
});
const poppins = Poppins({
  weight: ["400", "600", "700"],
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-projector-poppins",
});
const outfit = Outfit({
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-projector-outfit",
});
const allura = Allura({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-projector-allura",
});
const parisienne = Parisienne({
  weight: "400",
  subsets: ["latin"],
  display: "swap",
  preload: false,
  variable: "--font-projector-parisienne",
});

export const projectorFontVariables = [
  cinzel,
  lora,
  spectral,
  merriweather,
  cardo,
  cinzelDecorative,
  marcellus,
  manrope,
  montserrat,
  poppins,
  outfit,
  allura,
  parisienne,
]
  .map((font) => font.variable)
  .join(" ");
