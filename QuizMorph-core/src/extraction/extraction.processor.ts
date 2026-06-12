import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job } from 'bullmq';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../common/storage.service';
import { ExtractorClient, ExtractProgress } from './extractor.client';
import { AppConfig } from '../config/configuration';
import { EXTRACTION_QUEUE, ExtractionJobData } from './extraction.queue';
import { ExtractionResult } from '../common/extraction.schema';
import { QuestionType, AssetKind, Prisma } from '@prisma/client';

/**
 * Long-running extraction job. Calls the Python extractor, then persists
 * passages → questions → assets → asset links in one transaction.
 * Per CLAUDE.md §18: jobs are idempotent (process() clears prior data first)
 * and the worker lock duration is raised so long jobs aren't marked stalled.
 */
@Processor(EXTRACTION_QUEUE, {
  concurrency: 2,
  // raise the lock window so long extraction+LLM jobs aren't marked stalled
  lockDuration: parseInt(process.env.WORKER_LOCK_DURATION_MS ?? '2700000', 10),
  maxStalledCount: parseInt(process.env.WORKER_MAX_STALLED_COUNT ?? '5', 10),
})
export class ExtractionProcessor extends WorkerHost {
  private readonly logger = new Logger(ExtractionProcessor.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly extractor: ExtractorClient,
    private readonly config: ConfigService<AppConfig, true>,
  ) {
    super();
  }

  async process(job: Job<ExtractionJobData>): Promise<void> {
    const { documentId, pageStart, pageEnd } = job.data;
    const lockMs = this.config.get('worker', { infer: true }).lockDurationMs;

    try {
      await this.setStatus(documentId, 'PROCESSING', 10, 'Reading PDF');
      const doc = await this.prisma.document.findUnique({
        where: { id: documentId },
      });
      if (!doc) throw new Error('Document disappeared');

      const pdf = await this.storage.readSource(documentId);

      await this.setStatus(
        documentId,
        'PROCESSING',
        25,
        'Extracting text, figures & structuring with the model',
      );

      const result = await this.extractor.extract(
        pdf,
        doc.originalName,
        { pageStart, pageEnd },
        lockMs,
        (p) => {
          // fire-and-forget: a dropped progress write just means a slightly
          // stale bar until the next event; never fail the job over it.
          void this.updateProgress(documentId, p).catch(() => undefined);
        },
      );

      await this.setStatus(documentId, 'PROCESSING', 80, 'Saving results');
      await this.persist(documentId, result);

      await this.setStatus(documentId, 'READY', 100, 'Done');
      this.logger.log(
        `Document ${documentId}: ${result.questions.length} questions, ${result.assets.length} assets`,
      );
    } catch (err: any) {
      this.logger.error(`Extraction failed for ${documentId}: ${err.message}`);
      await this.prisma.document.update({
        where: { id: documentId },
        data: {
          status: 'FAILED',
          statusMessage: 'Extraction failed',
          error: String(err?.message ?? err).slice(0, 1000),
          progressInfo: Prisma.JsonNull,
        },
      });
      throw err; // let BullMQ record the failure / retry
    }
  }

  /** Persist the validated extraction result. */
  private async persist(documentId: string, result: ExtractionResult) {
    await this.storage.ensureDocDirs(documentId);

    // 1) write asset PNGs to storage, keyed by their extractor `ref`
    const assetRows: {
      ref: number;
      kind: AssetKind;
      page: number;
      bbox: number[];
      storagePath: string;
    }[] = [];

    for (const a of result.assets) {
      const name = `asset-${a.ref}.png`;
      await this.storage.writeAsset(
        documentId,
        name,
        Buffer.from(a.dataBase64, 'base64'),
      );
      assetRows.push({
        ref: a.ref,
        kind: a.kind as AssetKind,
        page: a.page,
        bbox: a.bbox,
        storagePath: name,
      });
    }

    await this.prisma.$transaction(async (tx) => {
      // authoritative page count from the extractor
      if (result.pageCount) {
        await tx.document.update({
          where: { id: documentId },
          data: { pageCount: result.pageCount },
        });
      }

      // 2) passages — remember created ids by their incoming `order`
      const passageOrderToId = new Map<number, string>();
      for (const p of result.passages) {
        const created = await tx.passage.create({
          data: { documentId, order: p.order, text: p.text },
        });
        passageOrderToId.set(p.order, created.id);
      }

      // 3) assets
      const assetRefToId = new Map<number, string>();
      for (const a of assetRows) {
        const created = await tx.asset.create({
          data: {
            documentId,
            kind: a.kind,
            page: a.page,
            bbox: a.bbox,
            storagePath: a.storagePath,
          },
        });
        assetRefToId.set(a.ref, created.id);
      }

      // 4) questions + asset links
      for (const q of result.questions) {
        const passageId =
          q.passageRef != null
            ? passageOrderToId.get(q.passageRef) ?? null
            : null;

        const created = await tx.question.create({
          data: {
            documentId,
            passageId,
            order: q.order,
            type: this.mapType(q.type),
            text: q.text,
            options: q.options,
            answerKey: q.answer ?? null,
            explanation: q.explanation ?? null,
            metadata: {
              sourcePage: q.sourcePage,
              confidence: q.confidence,
            },
          },
        });

        for (const ref of q.figureRefs) {
          const assetId = assetRefToId.get(ref);
          if (assetId) {
            await tx.assetLink.create({
              data: { assetId, questionId: created.id },
            });
          }
        }
      }
    });
  }

  private mapType(t: string): QuestionType {
    const valid = Object.values(QuestionType) as string[];
    return (valid.includes(t) ? t : 'UNKNOWN') as QuestionType;
  }

  /** Map a streamed per-page progress event onto the document row. */
  private async updateProgress(id: string, p: ExtractProgress) {
    const total = p.total || 1;
    // extraction occupies the 25→80 band of the overall bar; persist takes it
    // the rest of the way.
    const progress = Math.min(
      80,
      Math.round(25 + (p.done.length / total) * 55),
    );
    const message =
      p.inflight.length > 0
        ? `Structuring page${p.inflight.length > 1 ? 's' : ''} ${p.inflight.join(', ')} (${p.done.length}/${p.total})`
        : `Structured ${p.done.length}/${p.total} pages`;
    await this.prisma.document.update({
      where: { id },
      data: { progress, statusMessage: message, progressInfo: p as any },
    });
  }

  private async setStatus(
    id: string,
    status: 'PROCESSING' | 'READY' | 'FAILED',
    progress: number,
    message: string,
  ) {
    await this.prisma.document.update({
      where: { id },
      data: {
        status,
        progress,
        statusMessage: message,
        // progress detail is only meaningful while PROCESSING
        ...(status === 'PROCESSING' ? {} : { progressInfo: Prisma.JsonNull }),
      },
    });
  }
}
