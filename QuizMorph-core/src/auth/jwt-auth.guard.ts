import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';

/**
 * Validates the SPA's bearer JWT (issued by us after Google OAuth).
 * Accepts `Authorization: Bearer <token>` or a `qm_token` cookie.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const token = this.extractToken(req);
    if (!token) throw new UnauthorizedException('Missing auth token');

    try {
      const payload = await this.jwt.verifyAsync(token, {
        secret: this.config.get('jwtSecret', { infer: true }),
      });
      req.user = { userId: payload.sub, email: payload.email };
      return true;
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
  }

  private extractToken(req: any): string | null {
    const header: string | undefined = req.headers?.authorization;
    if (header?.startsWith('Bearer ')) return header.slice(7);
    const cookie: string | undefined = req.headers?.cookie;
    if (cookie) {
      const match = cookie.match(/(?:^|;\s*)qm_token=([^;]+)/);
      if (match) return decodeURIComponent(match[1]);
    }
    return null;
  }
}
