import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Req,
  Res,
  UseGuards,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, AuthUser } from '../common/current-user.decorator';
import { DocumentsService } from './documents.service';
import { FormsService } from '../forms/forms.service';
import { StorageService } from '../common/storage.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  ProcessDto,
  GenerateFormDto,
  UpdateQuestionDto,
  UpdateDocumentDto,
} from './dto';

@Controller('documents')
@UseGuards(JwtAuthGuard)
export class DocumentsController {
  constructor(
    private readonly documents: DocumentsService,
    private readonly forms: FormsService,
    private readonly storage: StorageService,
    private readonly prisma: PrismaService,
  ) {}

  /** Upload a PDF (multipart/form-data, field "file"). */
  @Post()
  async upload(@CurrentUser() user: AuthUser, @Req() req: any) {
    const file = await req.file?.();
    if (!file) throw new BadRequestException('No file uploaded');
    if (file.mimetype && !file.mimetype.includes('pdf')) {
      throw new BadRequestException('Only PDF files are accepted');
    }
    const buffer = await file.toBuffer();
    return this.documents.upload(user.userId, file.filename, buffer);
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.documents.list(user.userId);
  }

  @Get(':id')
  detail(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.documents.detail(user.userId, id);
  }

  @Get(':id/status')
  status(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.documents.status(user.userId, id);
  }

  @Patch(':id')
  rename(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: UpdateDocumentDto,
  ) {
    if (!dto.title) throw new BadRequestException('title required');
    return this.documents.rename(user.userId, id, dto.title);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.documents.remove(user.userId, id);
  }

  @Post(':id/process')
  process(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: ProcessDto,
  ) {
    return this.documents.process(user.userId, id, dto);
  }

  // ── review / edit ─────────────────────────────────────────────
  @Patch(':id/questions/:questionId')
  updateQuestion(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('questionId') questionId: string,
    @Body() dto: UpdateQuestionDto,
  ) {
    return this.documents.updateQuestion(user.userId, id, questionId, dto);
  }

  @Delete(':id/questions/:questionId')
  deleteQuestion(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('questionId') questionId: string,
  ) {
    return this.documents.deleteQuestion(user.userId, id, questionId);
  }

  // ── assets ────────────────────────────────────────────────────
  /** Stream a figure/page image, authz'd to the owning user. */
  @Get(':id/assets/:name')
  async asset(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Param('name') name: string,
    @Res() res: any,
  ) {
    await this.documents.status(user.userId, id); // ownership check
    const path = this.storage.assetPath(id, name);
    if (!(await this.storage.exists(path))) {
      throw new NotFoundException('Asset not found');
    }
    res.header('Content-Type', 'image/png');
    res.header('Cache-Control', 'private, max-age=86400');
    return res.send(this.storage.assetStream(id, name));
  }

  // ── Google Forms ──────────────────────────────────────────────
  @Post(':id/generate-form')
  generateForm(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: GenerateFormDto,
  ) {
    return this.forms.generate(user.userId, id, dto);
  }

  @Get(':id/forms')
  async listForms(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.documents.status(user.userId, id); // ownership check
    return this.prisma.generatedForm.findMany({
      where: { documentId: id },
      orderBy: { createdAt: 'desc' },
    });
  }
}
