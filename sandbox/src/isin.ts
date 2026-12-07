// ISIN helpers: 2-letter country code, 9 alphanumeric characters, 1 check digit.
// The check digit is a Luhn checksum over the characters expanded to digits (A=10 ... Z=35).

const ISIN_SHAPE = /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/;

function expandToDigits(value: string): string {
  let digits = "";
  for (const char of value) {
    const code = char.charCodeAt(0);
    digits += code >= 65 && code <= 90 ? String(code - 55) : char;
  }
  return digits;
}

function luhnIsValid(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
}

export function hasIsinShape(value: string): boolean {
  return ISIN_SHAPE.test(value);
}

export function isValidIsin(value: string): boolean {
  return hasIsinShape(value) && luhnIsValid(expandToDigits(value));
}

export function checkDigitFor(first11: string): string {
  for (let digit = 0; digit <= 9; digit++) {
    if (isValidIsin(first11 + digit)) return String(digit);
  }
  throw new Error(`No check digit found for ${first11}`);
}
