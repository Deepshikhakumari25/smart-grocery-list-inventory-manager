import { Unit } from '@prisma/client';

export interface ExternalBarcodeLookupResult {
  found: boolean;
  barcode: string;
  provider: string;
  name?: string | null;
  brand?: string | null;
  category?: string | null;
  defaultUnit?: Unit | null;
  rawPayload?: Record<string, unknown>;
}

export const BARCODE_PROVIDER = Symbol('BARCODE_PROVIDER');

export interface BarcodeProvider {
  lookup(barcode: string): Promise<ExternalBarcodeLookupResult>;
}
