import { Module } from '@nestjs/common';
import { IngestOcrProvider } from './ingest-ocr.provider';
import { OCR_PROVIDER } from './ocr-provider.interface';
import { ReceiptsController } from './receipts.controller';
import { ReceiptsService } from './receipts.service';

@Module({
  controllers: [ReceiptsController],
  providers: [
    ReceiptsService,
    {
      provide: OCR_PROVIDER,
      useClass: IngestOcrProvider,
    },
  ],
  exports: [ReceiptsService],
})
export class ReceiptsModule {}
