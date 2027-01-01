// Hides private data in what requests send and receive, before it leaves the page.

export const HIDDEN = "‹hidden›";

export interface Body {
  /** Private parts are already hidden. JSON when `isJson`. */
  text: string;
  isJson: boolean;
  /** `false` when it was too long and the end is missing. */
  isWhole: boolean;
}

const MAX_BODY = 20_000;

/** Names of fields that hold something nobody should share. Their words have spaces in between. */
const PRIVATE_NAMES = [
  /pass(?!eng)|secret|token|auth(?!or)|credential|session|cookie|[cx]srf|jwt|signature/,
  /\b(pwd?|otp|mfa|2fa|totp|sid|refresh|login|pin|pan|ssn|nip|dob|iban|pesel)\b/,
  /^key$|(api|private|access|client) ?key|security ?code|cv[vc]/,
  /card ?(num|no)|account ?(num|no)|national ?id|tax ?id/,
  /e ?mail|phone|mobile|user ?name|(first|last|full|given|family|middle) ?name|surname/,
  /birth|address|street|post ?code|postal|\bzip/,
];

function isPrivateName(name: string): boolean {
  const words = name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .toLowerCase()
    .trim();
  return PRIVATE_NAMES.some((pattern) => pattern.test(words));
}

/** Such as password=x, "password": "x" and password:"x", also with \" for the quotes. */
const NAMED_VALUE =
  /([\w.-]+)((?:\\?["'])?\s*[:=]\s*)(\\?"(?:[^"\\]|\\(?!"))*\\?"|'[^']*'|[^\s&,;(){}[\]"'\\]+)/g;

const JWT = /\beyJ[\w-]+\.[\w-]+(\.[\w-]*)*/g;
const LOGIN = /\b(Bearer|Basic)\s+[\w.~+/=-]+/gi;
const EMAIL = /[\w.+-]+(@|%40)[\w-]+(\.[\w-]+)+/g;
const CARD = /\b\d(?:[ -]?\d){12,18}\b/g;
const LONG_CODE = /[\w-]{24,}/g;
const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

/** Hides what looks private, wherever it is. */
export const hideInText = (text: string): string =>
  text
    .replace(NAMED_VALUE, (all, name: string, between: string) =>
      isPrivateName(name) ? `${name}${between}${HIDDEN}` : all,
    )
    .replace(JWT, HIDDEN)
    .replace(LOGIN, HIDDEN)
    .replace(EMAIL, HIDDEN)
    .replace(CARD, (digits) => (isCardNumber(digits) ? HIDDEN : digits))
    .replace(LONG_CODE, (code) => {
      const isRandom = /\d/.test(code) && /[a-z]/i.test(code) && !UUID.test(code);
      return isRandom ? HIDDEN : code;
    });

/** The last digit of a card number depends on the others. */
function isCardNumber(text: string): boolean {
  const digits = [...text.replace(/\D/g, "")].reverse().map(Number);
  const sum = digits.reduce((total, digit, index) => {
    const value = index % 2 === 1 ? digit * 2 : digit;
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0;
}

function hideInValue(value: unknown, isPrivate: boolean): unknown {
  if (typeof value === "string") {
    if (isPrivate) return value && HIDDEN;
    return hideInInnerJson(value) ?? hideInText(value);
  }
  if (typeof value === "number") {
    return isPrivate || hideInText(String(value)) === HIDDEN ? HIDDEN : value;
  }
  if (Array.isArray(value)) return value.map((item) => hideInValue(item, isPrivate));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [
      hideInText(name),
      hideInValue(item, isPrivate || isPrivateName(name)),
    ]),
  );
}

/** Some servers put JSON in a text inside JSON. */
function hideInInnerJson(text: string): string | undefined {
  if (!/^\s*[[{]/.test(text)) return undefined;
  try {
    return JSON.stringify(hideInValue(JSON.parse(text), false));
  } catch {
    return undefined;
  }
}

export function hideInJson(value: unknown): Body {
  const text = JSON.stringify(hideInValue(value, false)) ?? "";
  return { text: text.slice(0, MAX_BODY), isJson: true, isWhole: text.length <= MAX_BODY };
}

/** Fields of a form, or parameters of an address. A name can be there more than once. */
export function hideInFields(fields: Iterable<[string, unknown]>): Body {
  const all: Record<string, unknown> = {};
  for (const [name, value] of fields) {
    const text = typeof value === "string" ? value : "a file";
    all[name] = name in all ? [all[name], text].flat() : text;
  }
  return hideInJson(all);
}

const note = (text: string): Body => ({ text, isJson: false, isWhole: false });

/** `isCut` when there was more than could be read. */
export function hideInBody(text: string, type: string, isCut = false): Body | undefined {
  if (text === "") return undefined;
  if (!isCut) {
    try {
      return hideInJson(JSON.parse(text));
    } catch {
      // It isn't JSON.
    }
  }
  // Without the end, the names of the fields can't be told apart from the values.
  if (isCut) return note("Too long to show");
  // Without a type, Chrome says that a form written by hand is plain text.
  const isForm = /^(text\/plain.*)?$/.test(type) && /^[^\s=&]+=[^\s]*$/.test(text);
  if (isForm || type.includes("urlencoded")) return hideInFields(new URLSearchParams(text));
  if (!type.startsWith("text/plain") && type !== "")
    return note(`Not shown: ${type.split(";")[0]}`);
  const clean = hideInText(text);
  return { text: clean.slice(0, MAX_BODY), isJson: false, isWhole: clean.length <= MAX_BODY };
}
