import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import type { AuthenticatedRequest } from './interfaces/auth.interface.js';

describe('AuthController', () => {
  let controller: AuthController;
  const mockAuthService = {
    register: vi.fn(),
    login: vi.fn(),
    refreshTokens: vi.fn(),
    logout: vi.fn(),
    validateTokenPayload: vi.fn(),
    getProfile: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: mockAuthService,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('delegates register requests to AuthService', async () => {
    const dto = {
      name: 'Alice Doe',
      email: 'alice@example.com',
      password: 'strongpassword',
    };
    const expected = { message: 'User registered successfully', user: {} };
    mockAuthService.register.mockResolvedValue(expected);

    expect(await controller.register(dto)).toEqual(expected);
    expect(mockAuthService.register).toHaveBeenCalledWith(dto);
  });

  it('delegates login, refresh, logout, validate, and me requests', async () => {
    const req = {
      user: {
        sub: 'user-1',
        email: 'alice@example.com',
        role: 'USER',
        type: 'access',
      },
    } as AuthenticatedRequest;

    mockAuthService.login.mockResolvedValue({ accessToken: 'a', refreshToken: 'r' });
    await controller.login({ email: 'a@b.com', password: 'strongpassword' });
    expect(mockAuthService.login).toHaveBeenCalled();

    mockAuthService.refreshTokens.mockResolvedValue({ accessToken: 'a2', refreshToken: 'r2' });
    await controller.refresh({ refreshToken: 'r' });
    expect(mockAuthService.refreshTokens).toHaveBeenCalledWith('r');

    mockAuthService.logout.mockResolvedValue({ message: 'Logged out successfully' });
    await controller.logout(req);
    expect(mockAuthService.logout).toHaveBeenCalledWith('user-1');

    mockAuthService.validateTokenPayload.mockReturnValue({ valid: true });
    controller.validate(req);
    expect(mockAuthService.validateTokenPayload).toHaveBeenCalledWith(req.user);

    mockAuthService.getProfile.mockResolvedValue({ id: 'user-1' });
    await controller.me(req);
    expect(mockAuthService.getProfile).toHaveBeenCalledWith('user-1');
  });
});
