import { Module } from '@nestjs/common';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { AuthModule } from '../auth/auth.module';
import { ExtractionModule } from '../extraction/extraction.module';
import { FormsModule } from '../forms/forms.module';

@Module({
  imports: [AuthModule, ExtractionModule, FormsModule],
  controllers: [DocumentsController],
  providers: [DocumentsService],
  exports: [DocumentsService],
})
export class DocumentsModule {}
