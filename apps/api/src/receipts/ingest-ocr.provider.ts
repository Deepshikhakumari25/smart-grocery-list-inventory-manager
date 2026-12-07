import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Unit } from '@prisma/client';
import {
  OcrExtractedLine,
  OcrExtractionResult,
  OcrProvider,
} from './ocr-provider.interface';

const VALID_UNITS = new Set<string>(Object.values(Unit));

@Injectable()
export class IngestOcrProvider implements OcrProvider {
  private readonly logger = new Logger(IngestOcrProvider.name);

  constructor(private readonly configService: ConfigService) {}

  private normalizeUnit(raw?: string): Unit {
    if (!raw) return Unit.PIECE;
    const upper = raw.trim().toUpperCase();
    return VALID_UNITS.has(upper) ? (upper as Unit) : Unit.PIECE;
  }

  async extractReceipt(params: {
    buffer: Buffer;
    fileName: string;
    mimeType: string;
  }): Promise<OcrExtractionResult> {
    const baseUrl =
      this.configService.get<string>('ingest.url') ?? 'http://localhost:8100';
    const timeoutMs =
      this.configService.get<number>('ingest.timeoutMs') ?? 8000;

    try {
      const form = new FormData();
      const blob = new Blob([new Uint8Array(params.buffer)], {
        type: params.mimeType,
      });
      form.append('file', blob, params.fileName);

      const response = await fetch(`${baseUrl}/api/v1/receipts/extract`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const errText = await response.text();
        this.logger.warn(
          `Ingest OCR service returned HTTP ${response.status}: ${errText}`,
        );
        return {
          success: false,
          provider: 'ingest-http-error-fallback',
          ocrStatus: 'MANUAL',
          lines: [],
          warnings: [
            `OCR service returned ${response.status}; please enter or verify lines manually.`,
          ],
        };
      }

      const payload = (await response.json()) as {
        provider?: string;
        status?: string;
        store_name?: string | null;
        receipt_date?: string | null;
        currency?: string | null;
        total_amount?: number | null;
        raw_text?: string | null;
        warnings?: string[];
        lines?: Array<{
          line_number?: number;
          raw_text?: string;
          product_name: string;
          quantity?: number;
          unit?: string;
          unit_price?: number | null;
          total_price?: number | null;
        }>;
      };

      const lines: OcrExtractedLine[] = (payload.lines ?? []).map((line, idx) => ({
        lineNumber: line.line_number ?? idx + 1,
        rawText: line.raw_text,
        productName: line.product_name,
        quantity: line.quantity && line.quantity > 0 ? line.quantity : 1,
        unit: this.normalizeUnit(line.unit),
        unitPrice: line.unit_price ?? null,
        totalPrice: line.total_price ?? null,
      }));

      return {
        success: true,
        provider: payload.provider ?? 'ingest-ocr',
        ocrStatus: payload.status === 'FAILED' ? 'FAILED' : 'PROCESSED',
        storeName: payload.store_name ?? null,
        receiptDate: payload.receipt_date ?? null,
        currency: payload.currency ?? null,
        totalAmount: payload.total_amount ?? null,
        rawText: payload.raw_text ?? null,
        lines,
        warnings: payload.warnings ?? [],
        rawPayload: payload as unknown as Record<string, unknown>,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Ingest OCR service unreachable (${msg}); allowing manual receipt entry fallback.`,
      );
      return {
        success: false,
        provider: 'ingest-unavailable-fallback',
        ocrStatus: 'MANUAL',
        lines: [],
        warnings: [
          'Receipt OCR microservice is currently unavailable. Saved as draft for manual line entry.',
        ],
      };
    }
  }
}
