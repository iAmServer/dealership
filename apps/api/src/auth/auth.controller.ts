import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { ApiEnv } from '@dealership/config/node';
import type { AuthPrincipal, AuthTokenResponse, AuthUser, LoginRequest } from '@dealership/types';
import type { CookieOptions, Request, Response } from 'express';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { API_ENV } from '../config/api-env.js';
import { REFRESH_COOKIE } from './auth.constants.js';
import { loginSchema } from './auth.schemas.js';
import { AuthService, type Session } from './auth.service.js';
import { CurrentPrincipal } from './current-principal.decorator.js';
import { AuthenticatedOnly } from './permissions.decorator.js';
import { NotAudited } from '../audit/audited.decorator.js';
import { Public } from './public.decorator.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  @Public()
  @Post('login')
  @NotAudited('AuthService writes auth.* events')
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginRequest,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthTokenResponse> {
    return this.respond(res, await this.auth.login(body, req.ip ?? 'unknown'));
  }

  @Public()
  @Post('refresh')
  @NotAudited('AuthService writes auth.* events')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthTokenResponse> {
    try {
      return this.respond(
        res,
        await this.auth.refresh(this.refreshCookie(req), req.ip ?? 'unknown'),
      );
    } catch (error) {
      res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
      throw error;
    }
  }

  /** Public so a user with an expired access token can still sign out. */
  @Public()
  @Post('logout')
  @NotAudited('AuthService writes auth.* events')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(this.refreshCookie(req), req.ip ?? 'unknown');
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  @Get('me')
  @AuthenticatedOnly()
  me(@CurrentPrincipal() principal: AuthPrincipal): Promise<AuthUser> {
    return this.auth.currentUser(principal.userId);
  }

  private respond(res: Response, session: Session): AuthTokenResponse {
    res.cookie(REFRESH_COOKIE, session.refreshToken.token, {
      ...this.cookieOptions(),
      expires: session.refreshToken.expiresAt,
    });
    return session.response;
  }

  private refreshCookie(req: Request): string | undefined {
    const value: unknown = req.cookies?.[REFRESH_COOKIE];
    return typeof value === 'string' ? value : undefined;
  }

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
    };
  }
}
