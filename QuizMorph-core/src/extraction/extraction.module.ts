import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';
import { EXTRACTION_QUEUE } from './extraction.queue';
import { ExtractionQueue } from './extraction.queue';
import { ExtractionProcessor } from './extraction.processor';
import { ExtractorClient } from './extractor.client';

@Module({
  imports: [
    BullModule.registerQueueAsync({
      name: EXTRACTION_QUEUE,
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (_config: ConfigService<AppConfig, true>) => ({
        defaultJobOptions: {
          attempts: 2,
        },
      }),
    }),
  ],
  providers: [ExtractionQueue, ExtractionProcessor, ExtractorClient],
  exports: [ExtractionQueue, ExtractorClient],
})
export class ExtractionModule {}
