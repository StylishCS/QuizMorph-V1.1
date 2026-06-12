import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { google } from 'googleapis';
import { AppConfig } from '../config/configuration';
import { GoogleOAuthService } from './google-oauth.service';
import { UsersService } from '../users/users.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly googleOAuth: GoogleOAuthService,
    private readonly users: UsersService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  authUrl(state: string): string {
    return this.googleOAuth.authUrl(state);
  }

  /**
   * Handle the OAuth callback: exchange code, read the Google profile,
   * upsert the user (storing the refresh token), and issue our SPA JWT.
   */
  async handleGoogleCallback(code: string): Promise<{ token: string }> {
    const tokens = await this.googleOAuth.exchangeCode(code);
    if (!tokens.access_token) {
      throw new UnauthorizedException('Google did not return an access token');
    }

    const client = this.googleOAuth.client();
    client.setCredentials(tokens);

    const oauth2 = google.oauth2({ version: 'v2', auth: client });
    const { data } = await oauth2.userinfo.get();
    if (!data.id || !data.email) {
      throw new UnauthorizedException('Google profile missing id/email');
    }

    const user = await this.users.upsertFromGoogle({
      googleId: data.id,
      email: data.email,
      name: data.name ?? undefined,
      picture: data.picture ?? undefined,
      refreshToken: tokens.refresh_token ?? null,
    });

    const token = await this.jwt.signAsync(
      { sub: user.id, email: user.email },
      {
        secret: this.config.get('jwtSecret', { infer: true }),
        expiresIn: this.config.get('jwtExpiresIn', { infer: true }),
      },
    );

    return { token };
  }
}
