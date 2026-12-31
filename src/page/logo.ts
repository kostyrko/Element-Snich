// The whistle: a snitch is a whistleblower. scripts/icons.ts draws the toolbar icons from it too.
// The colours are shared with LayoutGauge and Auth Token Lab.
const TILE = "#082637";
const WHISTLE = "#52e0e6";
const PEA = "#f5b33c";

/** Shapes in a square of 32, from back to front. */
export const LOGO: [shape: string, colour: string][] = [
  ["M7 0H25a7 7 0 0 1 7 7V25a7 7 0 0 1-7 7H7a7 7 0 0 1-7-7V7a7 7 0 0 1 7-7z", TILE],
  ["M5 12h13.5a7.5 7.5 0 1 1-7.35 6H5a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1z", WHISTLE],
  ["M18.5 15.4a4.1 4.1 0 1 1 0 8.2a4.1 4.1 0 0 1 0-8.2z", TILE],
  ["M18.5 17.2a2.3 2.3 0 1 1 0 4.6a2.3 2.3 0 0 1 0-4.6z", PEA],
  ["M14.9 5a1.1 1.1 0 0 1 2.2 0v3.4a1.1 1.1 0 0 1-2.2 0z", PEA],
  ["M20.45 5.05a1.1 1.1 0 0 1 2.1.7l-1 3.2a1.1 1.1 0 0 1-2.1-.7z", PEA],
  ["M25.75 7.3a1.1 1.1 0 0 1 1.7 1.4l-2.2 2.6a1.1 1.1 0 0 1-1.7-1.4z", PEA],
];

/** For 16 pixels, where the small lines would blur. */
export const SMALL_LOGO: typeof LOGO = [
  LOGO[0] as (typeof LOGO)[number],
  ["M4 8H20a9 9 0 1 1-8.94 8H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2z", WHISTLE],
  ["M20 12a5 5 0 1 1 0 10a5 5 0 0 1 0-10z", TILE],
  ["M20 14a3 3 0 1 1 0 6a3 3 0 0 1 0-6z", PEA],
];
