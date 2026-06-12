import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import configuration, { AppConfig } from './config/configuration';
import { PrismaModule } from './prisma/prisma.module';
import { StorageModule } from './common/storage.service';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { ExtractionModule } from './extraction/extraction.module';
import { FormsModule } from './forms/forms.module';
import { DocumentsModule } from './documents/documents.module';
import { HealthController } from './health.controller';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, load: [configuration] }),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) => {
        const url = new URL(config.get('redisUrl', { infer: true }));
        return {
          connection: {
            host: url.hostname,
            port: parseInt(url.port || '6379', 10),
            password: url.password || undefined,
          },
        };
      },
    }),
    PrismaModule,
    StorageModule,
    AuthModule,
    UsersModule,
    ExtractionModule,
    FormsModule,
    DocumentsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
