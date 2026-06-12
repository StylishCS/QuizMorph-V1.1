import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import FormData from 'form-data';
import { AppConfig } from '../config/configuration';
import {
  ExtractionResult,
  parseExtraction,
} from '../common/extraction.schema';

/** Live per-page progress emitted by the extractor while it works. */
export interface ExtractProgress {
  total: number;
  pages: number[];
  done: number[];
  inflight: number[];
}

/** HTTP client for the Python FastAPI extractor (CLAUDE.md §8). */
@Injectable()
export class ExtractorClient {
  private readonly logger = new Logger(ExtractorClient.name);

  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  private get baseUrl() {
    return this.config.get('extractorUrl', { infer: true });
  }

  async health(): Promise<boolean> {
    try {
      await axios.get(`${this.baseUrl}/health`, { timeout: 5000 });
      return true;
    } catch {
      return false;
    }
  }

  async meta(
    pdf: Buffer,
    filename: string,
  ): Promise<{ pageCount: number; scanned: boolean }> {
    const form = new FormData();
    form.append('file', pdf, { filename, contentType: 'application/pdf' });
    const { data } = await axios.post(`${this.baseUrl}/meta`, form, {
      headers: form.getHeaders(),
      maxBodyLength: Infinity,
      timeout: 30000,
    });
    return { pageCount: data.pageCount ?? 0, scanned: !!data.scanned };
  }

  /**
   * Run extraction. The extractor streams NDJSON: many `progress` events as
   * pages start/finish, then a single `result`. We forward progress to
   * `onProgress` and Zod-validate + normalize the final result before returning.
   *
   * Streaming also keeps the connection active throughout the (long) job, so it
   * never looks idle/stalled, and lets the UI show real per-page progress.
   */
  async extract(
    pdf: Buffer,
    filename: string,
    options: { pageStart?: number; pageEnd?: number },
    lockDurationMs: number,
    onProgress?: (p: ExtractProgress) => void,
  ): Promise<ExtractionResult> {
    const form = new FormData();
    form.append('file', pdf, { filename, contentType: 'application/pdf' });
    if (options.pageStart != null) {
      form.append('pageStart', String(options.pageStart));
    }
    if (options.pageEnd != null) {
      form.append('pageEnd', String(options.pageEnd));
    }

    const response = await axios.post(`${this.baseUrl}/extract`, form, {
      headers: form.getHeaders(),
      maxBodyLength: Infinity,
      maxContentLength: Infinity,
      responseType: 'stream',
      // give the extractor (incl. LLM) up to the worker lock window
      timeout: Math.max(60000, lockDurationMs - 60000),
    });

    const stream = response.data as NodeJS.ReadableStream;
    let buffer = '';
    let result: unknown = null;
    let errorDetail: string | null = null;

    const handleLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      let event: any;
      try {
        event = JSON.parse(trimmed);
      } catch {
        this.logger.warn(`Skipping unparsable extractor line: ${trimmed.slice(0, 120)}`);
        return;
      }
      if (event.type === 'progress') {
        onProgress?.(event as ExtractProgress);
      } else if (event.type === 'result') {
        result = event;
      } else if (event.type === 'error') {
        errorDetail = event.detail ?? 'extractor error';
      }
    };

    for await (const chunk of stream) {
      buffer += chunk.toString('utf8');
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        handleLine(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
      }
    }
    if (buffer.trim()) handleLine(buffer);

    if (errorDetail) {
      throw new Error(`Extractor failed: ${errorDetail}`);
    }
    if (result == null) {
      throw new Error('Extractor stream ended without a result');
    }
    return parseExtraction(result);
  }
}
