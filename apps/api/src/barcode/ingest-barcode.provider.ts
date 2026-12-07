import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Unit } from '@prisma/client';
import {
  BarcodeProvider,
  ExternalBarcodeLookupResult,
} from './barcode-provider.interface';

const VALID_UNITS = new Set<string>(Object.values(Unit));

@Injectable()
export class IngestBarcodeProvider implements BarcodeProvider {
  private readonly logger = new Logger(IngestBarcodeProvider.name);

  constructor(private readonly configService: ConfigService) {}

  private normalizeUnit(raw?: string | null): Unit | null {
    if (!raw) return null;
    const upper = raw.trim().toUpperCase();
    return VALID_UNITS.has(upper) ? (upper as Unit) : null;
  }

  async lookup(barcode: string): Promise<ExternalBarcodeLookupResult> {
    const baseUrl =
      this.configService.get<string>('ingest.url') ?? 'http://localhost:8100';
    const timeoutMs =
      this.configService.get<number>('ingest.timeoutMs') ?? 8000;

    try {
      const response = await fetch(
        `${baseUrl}/api/v1/barcode/${encodeURIComponent(barcode)}`,
        {
          method: 'GET',
          signal: AbortSignal.timeout(timeoutMs),
        },
      );

      if (!response.ok) {
        this.logger.warn(
          `Barcode service returned HTTP ${response.status} for ${barcode}`,
        );
        return {
          found: false,
          barcode,
          provider: 'ingest-error-fallback',
        };
      }

      const payload = (await response.json()) as {
        found: boolean;
        barcode: string;
        provider?: string;
        name?: string | null;
        brand?: string | null;
        category?: string | null;
        default_unit?: string | null;
        raw?: Record<string, unknown>;
      };

      return {
        found: Boolean(payload.found),
        barcode: payload.barcode ?? barcode,
        provider: payload.provider ?? 'openfoodfacts',
        name: payload.name ?? null,
        brand: payload.brand ?? null,
        category: payload.category ?? null,
        defaultUnit: this.normalizeUnit(payload.default_unit),
        rawPayload: payload.raw,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Ingest barcode service unreachable (${msg}); returning unknown fallback.`,
      );
      return {
        found: false,
        barcode,
        provider: 'ingest-unavailable-fallback',
      };
    }
  }
}
