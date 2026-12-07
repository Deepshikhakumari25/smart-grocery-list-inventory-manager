export type BarcodeFormat = 'EAN_13' | 'UPC_A' | 'EAN_8';

export interface BarcodeValidationResult {
  valid: boolean;
  normalized: string;
  format?: BarcodeFormat;
  error?: string;
}

function computeMod10CheckDigit(digitsWithoutCheck: string): number {
  const digits = digitsWithoutCheck.split('').map(Number);
  const length = digits.length;
  let sum = 0;

  // GS1 standard weighting from rightmost data digit alternating 3, 1, 3, 1...
  for (let i = 0; i < length; i++) {
    const posFromRight = length - i;
    const weight = posFromRight % 2 === 1 ? 3 : 1;
    sum += digits[i] * weight;
  }

  return (10 - (sum % 10)) % 10;
}

export function validateBarcode(rawCode: string): BarcodeValidationResult {
  const normalized = rawCode.trim();
  if (!/^\d+$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Barcode must contain digits only',
    };
  }

  let format: BarcodeFormat | undefined;
  if (normalized.length === 13) {
    format = 'EAN_13';
  } else if (normalized.length === 12) {
    format = 'UPC_A';
  } else if (normalized.length === 8) {
    format = 'EAN_8';
  } else {
    return {
      valid: false,
      normalized,
      error: 'Unsupported barcode length. Supported formats: EAN-13 (13), UPC-A (12), EAN-8 (8)',
    };
  }

  const expectedCheck = computeMod10CheckDigit(normalized.slice(0, -1));
  const actualCheck = Number(normalized.slice(-1));
  if (expectedCheck !== actualCheck) {
    return {
      valid: false,
      normalized,
      format,
      error: `Invalid ${format} check digit`,
    };
  }

  return {
    valid: true,
    normalized,
    format,
  };
}
