/** Centralized, typed env configuration. Loaded via @nestjs/config. */
export interface AppConfig {
  nodeEnv: string;
  port: number;
  frontendUrl: string;
  apiPublicUrl: string;
  databaseUrl: string;
  redisUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  fileStoragePath: string;
  maxUploadBytes: number;
  maxPages: number;
  google: {
    clientId: string;
    clientSecret: string;
    callbackUrl: string;
  };
  extractorUrl: string;
  worker: {
    lockDurationMs: number;
    maxStalledCount: number;
  };
}

export default (): AppConfig => ({
  nodeEnv: process.env.NODE_ENV ?? 'development',
  port: parseInt(process.env.API_PORT ?? '3001', 10),
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:5173',
  apiPublicUrl: process.env.API_PUBLIC_URL ?? 'http://localhost:3001',
  databaseUrl: process.env.DATABASE_URL ?? '',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-insecure-secret',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '7d',
  fileStoragePath: process.env.FILE_STORAGE_PATH ?? './storage',
  maxUploadBytes: parseInt(process.env.MAX_UPLOAD_MB ?? '40', 10) * 1024 * 1024,
  maxPages: parseInt(process.env.MAX_PAGES ?? '60', 10),
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID ?? '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
    callbackUrl:
      process.env.GOOGLE_CALLBACK_URL ??
      'http://localhost:3001/auth/google/callback',
  },
  extractorUrl: process.env.EXTRACTOR_URL ?? 'http://localhost:8000',
  worker: {
    lockDurationMs: parseInt(process.env.WORKER_LOCK_DURATION_MS ?? '2700000', 10),
    maxStalledCount: parseInt(process.env.WORKER_MAX_STALLED_COUNT ?? '5', 10),
  },
});
