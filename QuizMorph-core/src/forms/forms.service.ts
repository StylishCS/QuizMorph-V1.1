import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { google, forms_v1 } from 'googleapis';
import { Readable } from 'stream';
import { PrismaService } from '../prisma/prisma.service';
import { StorageService } from '../common/storage.service';
import { GoogleOAuthService } from '../auth/google-oauth.service';
import { UsersService } from '../users/users.service';
import {
  sanitizeTitle,
  sanitizeFormText,
  sanitizeFormBody,
  sanitizeOption,
} from '../common/sanitize';
import { GenerateFormDto } from '../documents/dto';

type Doc = Awaited<ReturnType<PrismaService['document']['findUnique']>>;

@Injectable()
export class FormsService {
  private readonly logger = new Logger(FormsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly googleOAuth: GoogleOAuthService,
    private readonly users: UsersService,
  ) {}

  /**
   * Turn an extracted exam into a Google Form quiz in the user's Drive.
   * See CLAUDE.md §11. Images: each linked figure is uploaded to the user's
   * Drive, made link-readable, and referenced by URL so Forms can fetch it.
   */
  async generate(userId: string, documentId: string, dto: GenerateFormDto) {
    const doc = await this.prisma.document.findUnique({
      where: { id: documentId },
      include: {
        passages: { orderBy: { order: 'asc' } },
        questions: {
          orderBy: { order: 'asc' },
          include: { assetLinks: true },
        },
        assets: true,
      },
    });
    if (!doc) throw new NotFoundException('Document not found');
    if (doc.userId !== userId) throw new ForbiddenException('Not your document');
    if (doc.status !== 'READY') {
      throw new BadRequestException('Document is not ready');
    }
    if (doc.questions.length === 0) {
      throw new BadRequestException('No questions to generate a form from');
    }

    const refreshToken = await this.users.getRefreshToken(userId);
    if (!refreshToken) {
      throw new BadRequestException(
        'Missing Google authorization. Please sign in with Google again to grant Forms/Drive access.',
      );
    }

    const auth = this.googleOAuth.clientForUser(refreshToken);
    const drive = google.drive({ version: 'v3', auth });
    const forms = google.forms({ version: 'v1', auth });

    // 1) Upload figures referenced by any question to the user's Drive.
    const assetUrlById = await this.uploadAssets(drive, documentId, doc);

    // 2) Create the form (title only; description set via batchUpdate).
    const created = await forms.forms.create({
      requestBody: { info: { title: sanitizeTitle(doc.title) } },
    });
    const formId = created.data.formId!;
    const responderUri = created.data.responderUri ?? undefined;

    // 3) Build and apply the batchUpdate (quiz mode + items).
    const requests = this.buildRequests(doc, assetUrlById);
    await forms.forms.batchUpdate({
      formId,
      requestBody: { requests },
    });

    const editUrl = `https://docs.google.com/forms/d/${formId}/edit`;

    const record = await this.prisma.generatedForm.create({
      data: {
        documentId,
        googleFormId: formId,
        formUrl: responderUri,
        editUrl,
        timerSeconds: dto.timerSeconds ?? null,
        timerProvider: dto.timerSeconds
          ? dto.timerProvider ?? 'quilgo'
          : null,
      },
    });

    return {
      ...record,
      // Quilgo Option A: we don't have an API; surface guidance for the user.
      quilgo: dto.timerSeconds
        ? this.quilgoGuidance(editUrl, dto.timerSeconds)
        : null,
    };
  }

  /** Upload each linked figure to Drive, make it link-readable, return URLs. */
  private async uploadAssets(
    drive: ReturnType<typeof google.drive>,
    documentId: string,
    doc: NonNullable<Doc> & {
      questions: { assetLinks: { assetId: string }[] }[];
      assets: { id: string; storagePath: string; driveFileId: string | null }[];
    },
  ): Promise<Map<string, string>> {
    const neededAssetIds = new Set<string>();
    for (const q of doc.questions) {
      for (const link of q.assetLinks) neededAssetIds.add(link.assetId);
    }

    const urlById = new Map<string, string>();
    for (const asset of doc.assets) {
      if (!neededAssetIds.has(asset.id)) continue;
      try {
        const buffer = await this.storage.readAsset(
          documentId,
          asset.storagePath,
        );
        const fileRes = await drive.files.create({
          requestBody: {
            name: `quizmorph-${asset.id}.png`,
            mimeType: 'image/png',
          },
          media: {
            mimeType: 'image/png',
            body: Readable.from(buffer),
          },
          fields: 'id',
        });
        const fileId = fileRes.data.id!;
        // Make link-readable so Forms can fetch the image by URL.
        await drive.permissions.create({
          fileId,
          requestBody: { role: 'reader', type: 'anyone' },
        });
        await this.prisma.asset.update({
          where: { id: asset.id },
          data: { driveFileId: fileId },
        });
        urlById.set(
          asset.id,
          `https://drive.google.com/uc?export=view&id=${fileId}`,
        );
      } catch (err: any) {
        this.logger.warn(
          `Failed to upload asset ${asset.id}: ${err.message}. Skipping its image.`,
        );
      }
    }
    return urlById;
  }

  /** Build the ordered batchUpdate request list. */
  private buildRequests(
    doc: NonNullable<Doc> & {
      passages: { id: string; order: number; text: string }[];
      questions: any[];
    },
    assetUrlById: Map<string, string>,
  ): forms_v1.Schema$Request[] {
    const requests: forms_v1.Schema$Request[] = [];

    // Enable quiz mode.
    requests.push({
      updateSettings: {
        settings: { quizSettings: { isQuiz: true } },
        updateMask: 'quizSettings.isQuiz',
      },
    });

    let index = 0;
    const passageById = new Map(doc.passages.map((p) => [p.id, p]));
    const renderedPassages = new Set<string>();

    for (const q of doc.questions) {
      // Render a passage block once, immediately before its first question.
      if (q.passageId && !renderedPassages.has(q.passageId)) {
        const passage = passageById.get(q.passageId);
        if (passage) {
          requests.push({
            createItem: {
              item: {
                title: 'Passage',
                description: sanitizeFormBody(passage.text),
                textItem: {},
              },
              location: { index: index++ },
            },
          });
          renderedPassages.add(q.passageId);
        }
      }

      const item = this.buildQuestionItem(q, assetUrlById);
      requests.push({ createItem: { item, location: { index: index++ } } });
    }

    return requests;
  }

  private buildQuestionItem(
    q: any,
    assetUrlById: Map<string, string>,
  ): forms_v1.Schema$Item {
    const title = sanitizeFormText(q.text) || 'Question';
    const options: { label: string; text: string }[] = Array.isArray(q.options)
      ? q.options
      : [];

    // Attach the first linked figure (if any) as the question image.
    let image: forms_v1.Schema$Image | undefined;
    const firstAssetLink = q.assetLinks?.[0];
    if (firstAssetLink) {
      const url = assetUrlById.get(firstAssetLink.assetId);
      if (url) image = { sourceUri: url };
    }

    const item: forms_v1.Schema$Item = { title };

    if (
      (q.type === 'MULTIPLE_CHOICE' || q.type === 'TRUE_FALSE') &&
      options.length > 0
    ) {
      const correctValue = this.resolveCorrectChoice(q.answerKey, options);
      item.questionItem = {
        image,
        question: {
          required: false,
          choiceQuestion: {
            type: 'RADIO',
            options: options.map((o) => ({
              value: sanitizeOption(o.text || o.label),
            })),
          },
          grading: correctValue
            ? {
                pointValue: 1,
                correctAnswers: { answers: [{ value: correctValue }] },
              }
            : undefined,
        },
      };
    } else if (q.type === 'PARAGRAPH') {
      item.questionItem = {
        image,
        question: { textQuestion: { paragraph: true } },
      };
    } else {
      // SHORT_ANSWER / NUMERIC / MATCHING / UNKNOWN → short text
      const answer = q.answerKey ? sanitizeOption(q.answerKey) : null;
      item.questionItem = {
        image,
        question: {
          textQuestion: { paragraph: false },
          grading: answer
            ? {
                pointValue: 1,
                correctAnswers: { answers: [{ value: answer }] },
              }
            : undefined,
        },
      };
    }

    return item;
  }

  /**
   * Map a stored answer key to the option value Forms grades against.
   * Handles letter keys ("A"), label matches, and direct text matches.
   */
  private resolveCorrectChoice(
    answerKey: string | null,
    options: { label: string; text: string }[],
  ): string | null {
    if (!answerKey) return null;
    const key = answerKey.trim();

    // 1) exact label match (e.g. "A")
    const byLabel = options.find(
      (o) => o.label?.trim().toLowerCase() === key.toLowerCase(),
    );
    if (byLabel) return sanitizeOption(byLabel.text || byLabel.label);

    // 2) leading-letter form ("A)" / "A." / "A -")
    const letter = key.match(/^([A-Za-z])\b/)?.[1];
    if (letter) {
      const byLetter = options.find(
        (o) => o.label?.trim().toLowerCase() === letter.toLowerCase(),
      );
      if (byLetter) return sanitizeOption(byLetter.text || byLetter.label);
    }

    // 3) exact text match
    const byText = options.find(
      (o) => sanitizeOption(o.text) === sanitizeOption(key),
    );
    if (byText) return sanitizeOption(byText.text);

    // 4) fall back to the raw key (still gradable if it equals an option value)
    return sanitizeOption(key);
  }

  private quilgoGuidance(editUrl: string, timerSeconds: number) {
    const minutes = Math.round(timerSeconds / 60);
    return {
      provider: 'quilgo',
      minutes,
      message:
        'Quilgo has no public API to attach a timer automatically. To add the timer:',
      steps: [
        'Open the form in edit mode (link below).',
        'Install the Quilgo add-on from the Google Forms add-ons menu (puzzle icon).',
        `Open Quilgo and set the timer to ${minutes} minute(s).`,
        'Share the Quilgo link with your students.',
      ],
      editUrl,
    };
  }
}
