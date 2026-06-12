import { Injectable } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';

export const EXTRACTION_QUEUE = 'extraction';

export interface ExtractionJobData {
  documentId: string;
  pageStart?: number;
  pageEnd?: number;
}

@Injectable()
export class ExtractionQueue {
  constructor(
    @InjectQueue(EXTRACTION_QUEUE) private readonly queue: Queue,
  ) {}

  async enqueueExtraction(data: ExtractionJobData) {
    return this.queue.add('extract', data, {
      attempts: 2,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: 100,
      removeOnFail: 200,
    });
  }
}
