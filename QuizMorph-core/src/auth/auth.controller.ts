import {
  Controller,
  Get,
  Query,
  Res,
  Req,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { AppConfig } from '../config/configuration';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { CurrentUser, AuthUser } from '../common/current-user.decorator';
import { UsersService } from '../users/users.service';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  /** Start the OAuth flow: set a CSRF state cookie, redirect to Google. */
  @Get('google')
  google(@Res() res: any) {
    const state = randomBytes(16).toString('hex');
    res.header(
      'Set-Cookie',
      `qm_oauth_state=${state}; HttpOnly; Path=/; SameSite=Lax; Max-Age=600`,
    );
    this.redirect(res, this.auth.authUrl(state));
  }

  /**
   * Issue a real 302. On Nest+Fastify, reply.redirect() can leave the status
   * at the handler's default 200 (only the Location header gets set), which
   * browsers won't follow — so we set the status code explicitly.
   */
  private redirect(res: any, url: string) {
    res.status(302).header('Location', url).send();
  }

  /** OAuth callback: validate state, exchange code, issue JWT, bounce to SPA. */
  @Get('google/callback')
  async callback(
    @Req() req: any,
    @Res() res: any,
    @Query('code') code?: string,
    @Query('state') state?: string,
    @Query('error') error?: string,
  ) {
    const frontend = this.config.get('frontendUrl', { infer: true });
    if (error) return this.redirect(res, `${frontend}/login?error=${error}`);
    if (!code) throw new BadRequestException('Missing authorization code');

    const cookie: string | undefined = req.headers?.cookie;
    const expected = cookie?.match(/(?:^|;\s*)qm_oauth_state=([^;]+)/)?.[1];
    if (!expected || expected !== state) {
      return this.redirect(res, `${frontend}/login?error=state_mismatch`);
    }

    const { token } = await this.auth.handleGoogleCallback(code);

    // Hand the token to the SPA via a short-lived fragment redirect.
    res.header('Set-Cookie', 'qm_oauth_state=; HttpOnly; Path=/; Max-Age=0');
    this.redirect(res, `${frontend}/auth/callback#token=${token}`);
  }

  /** Current authenticated user. */
  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: AuthUser) {
    const full = await this.users.findById(user.userId);
    return this.users.publicProfile(full);
  }
}
