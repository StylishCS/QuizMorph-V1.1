import { Controller, Get } from '@nestjs/common';
import { ExtractorClient } from './extraction/extractor.client';

@Controller()
export class HealthController {
  constructor(private readonly extractor: ExtractorClient) {}

  @Get('health')
  async health() {
    return {
      status: 'ok',
      extractor: (await this.extractor.health()) ? 'up' : 'down',
      time: new Date().toISOString(),
    };
  }
}
