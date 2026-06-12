import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { google, Auth } from 'googleapis';
import { AppConfig } from '../config/configuration';

/**
 * Thin factory around googleapis OAuth2 clients. We do OAuth manually
 * (not passport) because of the documented passport+Fastify redirect issues
 * (CLAUDE.md §10).
 */
export const GOOGLE_SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/drive.file',
];

@Injectable()
export class GoogleOAuthService {
  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  /** A fresh OAuth2 client configured with our app credentials. */
  client(): Auth.OAuth2Client {
    const g = this.config.get('google', { infer: true });
    return new google.auth.OAuth2(g.clientId, g.clientSecret, g.callbackUrl);
  }

  /** The Google consent URL. `state` carries CSRF protection. */
  authUrl(state: string): string {
    return this.client().generateAuthUrl({
      access_type: 'offline', // we need a refresh token
      prompt: 'consent', // force refresh token issuance
      scope: GOOGLE_SCOPES,
      include_granted_scopes: true,
      state,
    });
  }

  /** Exchange the authorization code for tokens. */
  async exchangeCode(code: string): Promise<Auth.Credentials> {
    const client = this.client();
    const { tokens } = await client.getToken(code);
    return tokens;
  }

  /** Build a client already authorized as a user (for Drive/Forms calls). */
  clientForUser(refreshToken: string): Auth.OAuth2Client {
    const client = this.client();
    client.setCredentials({ refresh_token: refreshToken });
    return client;
  }
}
