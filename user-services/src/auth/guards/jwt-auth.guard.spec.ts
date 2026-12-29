import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { vi } from 'vitest';
import type { AuthenticatedRequest } from '../interfaces/auth.interface.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

describe('JwtAuthGuard', () => {
  const mockJwtService = {
    verifyAsync: vi.fn(),
  };
  const mockConfigService = {
    get: vi.fn((key: string) =>
      key === 'JWT_ACCESS_SECRET' ? 'test-access-secret' : undefined,
    ),
  };

  let guard: JwtAuthGuard;

  function createContext(authorization?: string) {
    const request = {
      headers: authorization ? { authorization } : {},
    } as AuthenticatedRequest;
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
      }),
    } as ExecutionContext;
    return { context, request };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    guard = new JwtAuthGuard(
      mockJwtService as unknown as JwtService,
      mockConfigService as unknown as ConfigService,
    );
  });

  it('allows valid access tokens and attaches user payload to request', async () => {
    const payload = {
      sub: 'user-1',
      email: 'alice@example.com',
      role: 'USER',
      type: 'access',
    };
    mockJwtService.verifyAsync.mockResolvedValue(payload);
    const { context, request } = createContext('Bearer valid-token');

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual(payload);
  });

  it('rejects missing bearer token', async () => {
    const { context } = createContext();
    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects refresh tokens used as bearer tokens', async () => {
    mockJwtService.verifyAsync.mockResolvedValue({
      sub: 'user-1',
      email: 'alice@example.com',
      role: 'USER',
      type: 'refresh',
    });
    const { context } = createContext('Bearer refresh-token');

    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects invalid or expired tokens', async () => {
    mockJwtService.verifyAsync.mockRejectedValue(new Error('jwt expired'));
    const { context } = createContext('Bearer expired-token');

    await expect(guard.canActivate(context)).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
