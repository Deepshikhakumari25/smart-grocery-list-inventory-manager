import { Module } from '@nestjs/common';
import { BARCODE_PROVIDER } from './barcode-provider.interface';
import { BarcodeController } from './barcode.controller';
import { BarcodeService } from './barcode.service';
import { IngestBarcodeProvider } from './ingest-barcode.provider';

@Module({
  controllers: [BarcodeController],
  providers: [
    BarcodeService,
    {
      provide: BARCODE_PROVIDER,
      useClass: IngestBarcodeProvider,
    },
  ],
  exports: [BarcodeService],
})
export class BarcodeModule {}
