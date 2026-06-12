import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Min,
  IsArray,
  ValidateNested,
  IsEnum,
} from 'class-validator';
import { Type } from 'class-transformer';

export class ProcessDto {
  @IsOptional()
  @IsBoolean()
  fullDocument?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  pageStart?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  pageEnd?: number;
}

export class GenerateFormDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  timerSeconds?: number;

  @IsOptional()
  @IsString()
  timerProvider?: string; // 'quilgo' | 'custom'
}

class OptionDto {
  @IsString() label: string;
  @IsString() text: string;
}

const QUESTION_TYPES = [
  'MULTIPLE_CHOICE',
  'TRUE_FALSE',
  'SHORT_ANSWER',
  'PARAGRAPH',
  'NUMERIC',
  'MATCHING',
  'UNKNOWN',
] as const;

/** Partial update of an extracted question from the review/edit UI. */
export class UpdateQuestionDto {
  @IsOptional() @IsString() text?: string;

  @IsOptional() @IsEnum(QUESTION_TYPES)
  type?: (typeof QUESTION_TYPES)[number];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => OptionDto)
  options?: OptionDto[];

  @IsOptional() @IsString() answerKey?: string | null;
  @IsOptional() @IsString() explanation?: string | null;
  @IsOptional() @IsInt() order?: number;
  @IsOptional() @IsString() passageId?: string | null;
}

export class UpdateDocumentDto {
  @IsOptional() @IsString() title?: string;
}
