import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import { vi } from 'vitest';
import { AuthService } from './auth.service.js';
import { Registration } from './entities/registration.entity.js';
import { hashPassword, hashToken } from './utils/password.util.js';

describe('AuthService', () => {
  let service: AuthService;
  const mockQueryBuilder = {
    addSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    getOne: vi.fn(),
  };
  const mockRepository = {
    findOne: vi.fn(),
    create: vi.fn(),
    save: vi.fn(),
    update: vi.fn(),
    createQueryBuilder: vi.fn(() => mockQueryBuilder),
  };
  const mockJwtService = {
    signAsync: vi.fn(),
    verifyAsync: vi.fn(),
  };
  const env: Record<string, string> = {
    JWT_ACCESS_SECRET: 'test-access-secret',
    JWT_REFRESH_SECRET: 'test-refresh-secret',
    JWT_ACCESS_EXPIRES_IN: '15m',
    JWT_REFRESH_EXPIRES_IN: '7d',
  };
  const mockConfigService = {
    get: vi.fn((key: string, defaultValue?: string) => env[key] ?? defaultValue),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    mockQueryBuilder.addSelect.mockReturnThis();
    mockQueryBuilder.where.mockReturnThis();
    mockRepository.createQueryBuilder.mockReturnValue(mockQueryBuilder);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: getRepositoryToken(Registration),
          useValue: mockRepository,
        },
        {
          provide: JwtService,
          useValue: mockJwtService,
        },
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('registers a user, hashes the password, and omits sensitive fields', async () => {
    const now = new Date();
    mockRepository.findOne.mockResolvedValue(null);
    mockRepository.create.mockImplementation((data: Partial<Registration>) => ({
      ...data,
    }));
    mockRepository.save.mockImplementation(
      async (data: Partial<Registration>) => ({
        id: '11111111-1111-1111-1111-111111111111',
        ...data,
        role: 'USER',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      }),
    );

    const result = await service.register({
      name: '  Alice Doe  ',
      email: '  ALICE@Example.com ',
      password: 'strongpassword',
      phone: '9999999999',
    });

    expect(mockRepository.findOne).toHaveBeenCalledWith({
      where: { email: 'alice@example.com' },
    });
    const createdArg = mockRepository.create.mock.calls[0]?.[0] as Registration;
    expect(createdArg.password).not.toBe('strongpassword');
    expect(createdArg.password).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(result.message).toBe('User registered successfully');
    expect(result.user.email).toBe('alice@example.com');
    expect('password' in result.user).toBe(false);
    expect('refreshTokenHash' in result.user).toBe(false);
  });

  it('throws ConflictException when email already exists', async () => {
    mockRepository.findOne.mockResolvedValue({ id: 'existing-id' });

    await expect(
      service.register({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'strongpassword',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('throws ConflictException on PostgreSQL unique constraint violation', async () => {
    mockRepository.findOne.mockResolvedValue(null);
    mockRepository.create.mockImplementation((data: Partial<Registration>) => ({
      ...data,
    }));
    const uniqueError = new QueryFailedError('INSERT', [], {
      code: '23505',
      message: 'duplicate key value violates unique constraint',
    } as unknown as Error);
    mockRepository.save.mockRejectedValue(uniqueError);

    await expect(
      service.register({
        name: 'Alice',
        email: 'alice@example.com',
        password: 'strongpassword',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('throws BadRequestException for invalid registration input', async () => {
    await expect(
      service.register({ name: '', email: 'a@b.com', password: 'strongpassword' }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.register({
        name: 'Alice',
        email: 'invalid-email',
        password: 'strongpassword',
      }),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.register({ name: 'Alice', email: 'a@b.com', password: 'short' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('logs in a user, issues access and refresh tokens, and stores hashed refresh token', async () => {
    const hashedPassword = await hashPassword('strongpassword');
    const now = new Date();
    mockQueryBuilder.getOne.mockResolvedValue({
      id: 'user-1',
      name: 'Alice Doe',
      email: 'alice@example.com',
      password: hashedPassword,
      refreshTokenHash: null,
      phone: null,
      role: 'USER',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    });
    mockJwtService.signAsync
      .mockResolvedValueOnce('access-jwt')
      .mockResolvedValueOnce('refresh-jwt');
    mockRepository.update.mockResolvedValue({ affected: 1 });

    const result = await service.login({
      email: 'ALICE@example.com',
      password: 'strongpassword',
    });

    expect(result.message).toBe('Login successful');
    expect(result.accessToken).toBe('access-jwt');
    expect(result.refreshToken).toBe('refresh-jwt');
    expect('password' in result.user).toBe(false);
    expect('refreshTokenHash' in result.user).toBe(false);
    expect(mockRepository.update).toHaveBeenCalledWith('user-1', {
      refreshTokenHash: hashToken('refresh-jwt'),
    });
  });

  it('rejects login with wrong password or inactive user', async () => {
    const hashedPassword = await hashPassword('strongpassword');
    mockQueryBuilder.getOne.mockResolvedValue({
      id: 'user-1',
      email: 'alice@example.com',
      password: hashedPassword,
      isActive: true,
    });

    await expect(
      service.login({ email: 'alice@example.com', password: 'wrongpassword' }),
    ).rejects.toThrow(UnauthorizedException);

    mockQueryBuilder.getOne.mockResolvedValue({
      id: 'user-1',
      email: 'alice@example.com',
      password: hashedPassword,
      isActive: false,
    });

    await expect(
      service.login({ email: 'alice@example.com', password: 'strongpassword' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('refreshes and rotates tokens when refresh token matches stored hash', async () => {
    const oldRefresh = 'old-refresh-jwt';
    mockJwtService.verifyAsync.mockResolvedValue({
      sub: 'user-1',
      email: 'alice@example.com',
      role: 'USER',
      type: 'refresh',
    });
    mockQueryBuilder.getOne.mockResolvedValue({
      id: 'user-1',
      email: 'alice@example.com',
      role: 'USER',
      isActive: true,
      refreshTokenHash: hashToken(oldRefresh),
    });
    mockJwtService.signAsync
      .mockResolvedValueOnce('new-access-jwt')
      .mockResolvedValueOnce('new-refresh-jwt');
    mockRepository.update.mockResolvedValue({ affected: 1 });

    const result = await service.refreshTokens(oldRefresh);

    expect(result.accessToken).toBe('new-access-jwt');
    expect(result.refreshToken).toBe('new-refresh-jwt');
    expect(mockRepository.update).toHaveBeenCalledWith('user-1', {
      refreshTokenHash: hashToken('new-refresh-jwt'),
    });
  });

  it('rejects revoked refresh token or access token passed to refresh', async () => {
    mockJwtService.verifyAsync.mockResolvedValue({
      sub: 'user-1',
      email: 'alice@example.com',
      role: 'USER',
      type: 'access',
    });
    await expect(service.refreshTokens('access-jwt')).rejects.toThrow(
      UnauthorizedException,
    );

    mockJwtService.verifyAsync.mockResolvedValue({
      sub: 'user-1',
      email: 'alice@example.com',
      role: 'USER',
      type: 'refresh',
    });
    mockQueryBuilder.getOne.mockResolvedValue({
      id: 'user-1',
      isActive: true,
      refreshTokenHash: null,
    });
    await expect(service.refreshTokens('old-refresh-jwt')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('clears stored refresh token hash on logout', async () => {
    mockRepository.update.mockResolvedValue({ affected: 1 });

    const result = await service.logout('user-1');

    expect(mockRepository.update).toHaveBeenCalledWith('user-1', {
      refreshTokenHash: null,
    });
    expect(result).toEqual({ message: 'Logged out successfully' });
  });

  it('validates token payload cleanly', () => {
    expect(
      service.validateTokenPayload({
        sub: 'user-1',
        email: 'alice@example.com',
        role: 'USER',
        type: 'access',
      }),
    ).toEqual({
      valid: true,
      user: {
        id: 'user-1',
        email: 'alice@example.com',
        role: 'USER',
      },
    });
  });
});
