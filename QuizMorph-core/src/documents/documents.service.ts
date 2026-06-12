import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../common/storage.service';
import { AppConfig } from '../config/configuration';
import { quickPageCount, looksLikePdf } from '../common/pdf.util';
import { ExtractionQueue } from '../extraction/extraction.queue';
import { ProcessDto, UpdateQuestionDto } from './dto';

@Injectable()
export class DocumentsService {
  private readonly logger = new Logger(DocumentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly queue: ExtractionQueue,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  /** Create a Document row and persist the uploaded PDF to storage. */
  async upload(userId: string, originalName: string, buffer: Buffer) {
    if (!looksLikePdf(buffer)) {
      throw new BadRequestException('File is not a valid PDF');
    }
    const maxBytes = this.config.get('maxUploadBytes', { infer: true });
    if (buffer.length > maxBytes) {
      throw new BadRequestException('PDF exceeds size limit');
    }

    const pageCount = quickPageCount(buffer);
    const maxPages = this.config.get('maxPages', { infer: true });
    if (pageCount > maxPages) {
      throw new BadRequestException(
        `PDF has ${pageCount} pages; limit is ${maxPages}`,
      );
    }

    const title = originalName.replace(/\.pdf$/i, '') || 'Untitled exam';
    const doc = await this.prisma.document.create({
      data: {
        userId,
        title,
        originalName,
        storagePath: '', // set below once we know the id
        pageCount,
        status: 'UPLOADED',
      },
    });

    const path = await this.storage.writeSource(doc.id, buffer);
    return this.prisma.document.update({
      where: { id: doc.id },
      data: { storagePath: path },
    });
  }

  async list(userId: string) {
    return this.prisma.document.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      include: {
        _count: { select: { questions: true } },
        forms: { orderBy: { createdAt: 'desc' }, take: 1 },
      },
    });
  }

  /** Full detail for the review/edit screen. */
  async detail(userId: string, id: string) {
    const doc = await this.prisma.document.findUnique({
      where: { id },
      include: {
        passages: {
          orderBy: { order: 'asc' },
          include: { assetLinks: true },
        },
        questions: {
          orderBy: { order: 'asc' },
          include: { assetLinks: true },
        },
        assets: true,
        forms: { orderBy: { createdAt: 'desc' } },
      },
    });
    this.assertOwner(doc, userId);
    return doc;
  }

  async status(userId: string, id: string) {
    const doc = await this.findOwned(userId, id);
    return {
      id: doc.id,
      status: doc.status,
      progress: doc.progress,
      statusMessage: doc.statusMessage,
      progressInfo: doc.progressInfo,
      error: doc.error,
      pageCount: doc.pageCount,
    };
  }

  async rename(userId: string, id: string, title: string) {
    await this.findOwned(userId, id);
    return this.prisma.document.update({ where: { id }, data: { title } });
  }

  async remove(userId: string, id: string) {
    await this.findOwned(userId, id);
    await this.prisma.document.delete({ where: { id } });
    await this.storage.remove(id).catch(() => undefined);
    return { ok: true };
  }

  /** Validate the page range and enqueue an extraction job. */
  async process(userId: string, id: string, dto: ProcessDto) {
    const doc = await this.findOwned(userId, id);

    let pageStart: number | undefined;
    let pageEnd: number | undefined;

    if (!dto.fullDocument) {
      if (dto.pageStart != null || dto.pageEnd != null) {
        pageStart = dto.pageStart ?? 1;
        pageEnd = dto.pageEnd ?? (doc.pageCount || pageStart);
        if (pageEnd < pageStart) {
          throw new BadRequestException('pageEnd must be >= pageStart');
        }
        if (doc.pageCount && pageEnd > doc.pageCount) {
          throw new BadRequestException(
            `pageEnd exceeds page count (${doc.pageCount})`,
          );
        }
      }
    }

    await this.prisma.document.update({
      where: { id },
      data: {
        status: 'PROCESSING',
        progress: 0,
        statusMessage: 'Queued for extraction',
        error: null,
        // clear any previous extraction so re-processing is idempotent
        passages: { deleteMany: {} },
        questions: { deleteMany: {} },
        assets: { deleteMany: {} },
      },
    });

    await this.queue.enqueueExtraction({ documentId: id, pageStart, pageEnd });
    return { status: 'PROCESSING' };
  }

  // ── Review / edit ─────────────────────────────────────────────
  async updateQuestion(
    userId: string,
    docId: string,
    questionId: string,
    dto: UpdateQuestionDto,
  ) {
    await this.findOwned(userId, docId);
    const question = await this.prisma.question.findFirst({
      where: { id: questionId, documentId: docId },
    });
    if (!question) throw new NotFoundException('Question not found');

    const metadata = {
      ...(question.metadata as object),
      edited: true,
    };

    return this.prisma.question.update({
      where: { id: questionId },
      data: {
        text: dto.text ?? undefined,
        type: dto.type ?? undefined,
        options: dto.options ? (dto.options as any) : undefined,
        answerKey: dto.answerKey === undefined ? undefined : dto.answerKey,
        explanation:
          dto.explanation === undefined ? undefined : dto.explanation,
        order: dto.order ?? undefined,
        passageId: dto.passageId === undefined ? undefined : dto.passageId,
        metadata,
      },
    });
  }

  async deleteQuestion(userId: string, docId: string, questionId: string) {
    await this.findOwned(userId, docId);
    await this.prisma.question.deleteMany({
      where: { id: questionId, documentId: docId },
    });
    return { ok: true };
  }

  // ── helpers ───────────────────────────────────────────────────
  private async findOwned(userId: string, id: string) {
    const doc = await this.prisma.document.findUnique({ where: { id } });
    this.assertOwner(doc, userId);
    return doc!;
  }

  private assertOwner(
    doc: { userId: string } | null,
    userId: string,
  ): asserts doc {
    if (!doc) throw new NotFoundException('Document not found');
    if (doc.userId !== userId) {
      throw new ForbiddenException('Not your document');
    }
  }
}
