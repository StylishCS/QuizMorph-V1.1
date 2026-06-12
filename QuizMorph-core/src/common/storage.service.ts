import { Injectable, Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { promises as fs, createReadStream } from 'fs';
import { join, resolve } from 'path';
import { AppConfig } from '../config/configuration';

/**
 * Local-filesystem storage. Layout:
 *   <root>/<documentId>/source.pdf
 *   <root>/<documentId>/assets/<name>.png
 *
 * Swap this implementation for S3/MinIO in prod (CLAUDE.md §15) without
 * touching callers.
 */
@Injectable()
export class StorageService {
  private readonly root: string;

  constructor(config: ConfigService<AppConfig, true>) {
    this.root = resolve(config.get('fileStoragePath', { infer: true }));
  }

  docDir(documentId: string): string {
    return join(this.root, documentId);
  }

  assetsDir(documentId: string): string {
    return join(this.docDir(documentId), 'assets');
  }

  sourcePath(documentId: string): string {
    return join(this.docDir(documentId), 'source.pdf');
  }

  assetPath(documentId: string, name: string): string {
    // prevent path traversal
    const safe = name.replace(/[^a-zA-Z0-9._-]/g, '_');
    return join(this.assetsDir(documentId), safe);
  }

  async ensureDocDirs(documentId: string): Promise<void> {
    await fs.mkdir(this.assetsDir(documentId), { recursive: true });
  }

  async writeSource(documentId: string, buffer: Buffer): Promise<string> {
    await this.ensureDocDirs(documentId);
    const path = this.sourcePath(documentId);
    await fs.writeFile(path, buffer);
    return path;
  }

  async readSource(documentId: string): Promise<Buffer> {
    return fs.readFile(this.sourcePath(documentId));
  }

  /** Write a cropped asset PNG and return its (sanitized) filename. */
  async writeAsset(
    documentId: string,
    name: string,
    buffer: Buffer,
  ): Promise<string> {
    await this.ensureDocDirs(documentId);
    const path = this.assetPath(documentId, name);
    await fs.writeFile(path, buffer);
    return name;
  }

  async readAsset(documentId: string, name: string): Promise<Buffer> {
    return fs.readFile(this.assetPath(documentId, name));
  }

  assetStream(documentId: string, name: string) {
    return createReadStream(this.assetPath(documentId, name));
  }

  async exists(path: string): Promise<boolean> {
    try {
      await fs.access(path);
      return true;
    } catch {
      return false;
    }
  }

  async remove(documentId: string): Promise<void> {
    await fs.rm(this.docDir(documentId), { recursive: true, force: true });
  }
}

@Global()
@Module({
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
