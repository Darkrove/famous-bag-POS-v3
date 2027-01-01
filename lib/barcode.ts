/**
 * EAN-13 barcode utilities (pure TypeScript, no dependencies, no JSX).
 *
 * Rendering is left to components: `ean13Bars` returns the 95 modules
 * (true = black bar, false = white space) and the caller draws rects.
 *
 * Internal codes: prefix 200 is in the GS1 restricted-circulation range
 * (200-299), reserved for in-store / internal use, so generated codes will
 * not clash with manufacturer barcodes scanned from branded products.
 */

/** L (odd parity) encodings for digits 0-9, 7 modules each. */
const L_CODES: readonly string[] = [
  "0001101",
  "0011001",
  "0010011",
  "0111101",
  "0100011",
  "0110001",
  "0101111",
  "0111011",
  "0110111",
  "0001011",
];

/** G (even parity) encodings for digits 0-9, 7 modules each. */
const G_CODES: readonly string[] = [
  "0100111",
  "0110011",
  "0011011",
  "0100001",
  "0011101",
  "0111001",
  "0000101",
  "0010001",
  "0001001",
  "0010111",
];

/** R encodings for digits 0-9 (bitwise complement of L), 7 modules each. */
const R_CODES: readonly string[] = [
  "1110010",
  "1100110",
  "1101100",
  "1000010",
  "1011100",
  "1001110",
  "1010000",
  "1000100",
  "1001000",
  "1110100",
];

/**
 * Parity pattern for the six left-hand digits, selected by the first digit
 * of the code (which is encoded only through this pattern, not as bars).
 */
const LEFT_PARITY: readonly string[] = [
  "LLLLLL", // 0
  "LLGLGG", // 1
  "LLGGLG", // 2
  "LLGGGL", // 3
  "LGLLGG", // 4
  "LGGLLG", // 5
  "LGGGLL", // 6
  "LGLGLG", // 7
  "LGLGGL", // 8
  "LGGLGL", // 9
];

const INTERNAL_PREFIX = "200";
/** Digits available between the 3-digit prefix and the check digit. */
const INTERNAL_NUMBER_DIGITS = 9;

/**
 * Compute the EAN-13 check digit for the first twelve digits.
 * Returns a number 0-9, or -1 if the input is not exactly 12 digits.
 */
export function ean13CheckDigit(twelveDigits: string): number {
  if (!/^\d{12}$/.test(twelveDigits)) return -1;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = twelveDigits.charCodeAt(i) - 48; // '0' === 48
    // Positions are 1-based from the left: odd positions weigh 1, even weigh 3.
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  return (10 - (sum % 10)) % 10;
}

/** True when `code` is a 13-digit string with a correct check digit. */
export function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  return ean13CheckDigit(code.slice(0, 12)) === code.charCodeAt(12) - 48;
}

/**
 * Generate a valid internal EAN-13: "200" + 9-digit number + check digit.
 *
 * Pass a seed (e.g. a running counter) for deterministic codes; the seed is
 * taken modulo 10^9. Without a seed, a time/random based number is used.
 * Uniqueness is not guaranteed — callers should check against existing
 * barcodes and retry with another seed if needed.
 */
export function generateInternalBarcode(seedNumber?: number): string {
  const modulus = 10 ** INTERNAL_NUMBER_DIGITS;
  const raw =
    seedNumber === undefined || !Number.isFinite(seedNumber)
      ? Date.now() * 1000 + Math.floor(Math.random() * 1000)
      : Math.floor(Math.abs(seedNumber));
  const body =
    INTERNAL_PREFIX + String(raw % modulus).padStart(INTERNAL_NUMBER_DIGITS, "0");
  return body + String(ean13CheckDigit(body));
}

/**
 * The 95 modules of an EAN-13 symbol: true = bar, false = space.
 * Layout: start guard 101, six left digits (L/G per first-digit parity),
 * centre guard 01010, six right digits (R), end guard 101.
 * Returns null if `code` is not a valid EAN-13.
 */
export function ean13Bars(code: string): boolean[] | null {
  if (!isValidEan13(code)) return null;

  const digits = code.split("").map((ch) => ch.charCodeAt(0) - 48);
  const parity = LEFT_PARITY[digits[0] as number] as string;

  let bits = "101";
  for (let i = 0; i < 6; i++) {
    const digit = digits[i + 1] as number;
    bits += parity[i] === "L" ? L_CODES[digit] : G_CODES[digit];
  }
  bits += "01010";
  for (let i = 0; i < 6; i++) {
    bits += R_CODES[digits[i + 7] as number];
  }
  bits += "101";

  return bits.split("").map((bit) => bit === "1");
}
