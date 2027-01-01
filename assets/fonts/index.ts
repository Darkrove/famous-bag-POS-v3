import { Inter as FontSans, Outfit as FontHeading } from "next/font/google";

// NOTE (v3): local font binaries cannot be pushed via the GitHub snapshot
// connector (UTF-8 only), so heading/body use Google fonts with the same
// CSS variables. Swap back to next/font/local if font files are added.
export const fontSans = FontSans({
  subsets: ["latin"],
  variable: "--font-sans",
});

export const fontHeading = FontHeading({
  subsets: ["latin"],
  variable: "--font-heading",
  weight: ["600", "700"],
});

export const fontSatoshi = FontSans({
  subsets: ["latin"],
  variable: "--font-satoshi",
  display: "swap",
});
