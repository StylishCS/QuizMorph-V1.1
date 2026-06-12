import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface GoogleProfile {
  googleId: string;
  email: string;
  name?: string;
  picture?: string;
  refreshToken?: string | null;
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Upsert a user from a Google profile, preserving an existing refresh token. */
  async upsertFromGoogle(profile: GoogleProfile) {
    const existing = await this.prisma.user.findUnique({
      where: { googleId: profile.googleId },
    });

    // Google only returns a refresh token on first consent; never overwrite a
    // good stored token with null on subsequent logins.
    const refreshToken =
      profile.refreshToken ?? existing?.googleRefreshToken ?? null;

    return this.prisma.user.upsert({
      where: { googleId: profile.googleId },
      create: {
        googleId: profile.googleId,
        email: profile.email,
        name: profile.name,
        picture: profile.picture,
        googleRefreshToken: refreshToken,
      },
      update: {
        email: profile.email,
        name: profile.name,
        picture: profile.picture,
        googleRefreshToken: refreshToken,
      },
    });
  }

  async findById(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    return user;
  }

  /** The refresh token we need to act on the user's behalf (Drive/Forms). */
  async getRefreshToken(userId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { googleRefreshToken: true },
    });
    return user?.googleRefreshToken ?? null;
  }

  publicProfile(user: {
    id: string;
    email: string;
    name: string | null;
    picture: string | null;
  }) {
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      picture: user.picture,
    };
  }
}
