import { Unit } from '@prisma/client';

export interface OcrExtractedLine {
  lineNumber: number;
  rawText?: string;
  productName: string;
  quantity: number;
  unit: Unit;
  unitPrice?: number | null;
  totalPrice?: number | null;
}

export interface OcrExtractionResult {
  success: boolean;
  provider: string;
  ocrStatus: 'PROCESSED' | 'MANUAL' | 'FAILED';
  storeName?: string | null;
  receiptDate?: string | null;
  currency?: string | null;
  totalAmount?: number | null;
  rawText?: string | null;
  lines: OcrExtractedLine[];
  warnings: string[];
  rawPayload?: Record<string, unknown>;
}

export const OCR_PROVIDER = Symbol('OCR_PROVIDER');

export interface OcrProvider {
  extractReceipt(params: {
    buffer: Buffer;
    fileName: string;
    mimeType: string;
  }): Promise<OcrExtractionResult>;
}
