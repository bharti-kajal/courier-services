import { BadRequestException, ConflictException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import { vi } from 'vitest';
import { AuthService } from './auth.service.js';
import { Registration } from './entities/registration.entity.js';

describe('AuthService', () => {
  let service: AuthService;
  const mockRepository = {
    findOne: vi.fn(),
    create: vi.fn(),
    save: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        {
          provide: getRepositoryToken(Registration),
          useValue: mockRepository,
        },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('registers a user, hashes the password, and omits password from the response', async () => {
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
    expect(result.user.name).toBe('Alice Doe');
    expect('password' in result.user).toBe(false);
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

  it('throws BadRequestException for invalid input', async () => {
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
});
