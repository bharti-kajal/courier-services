import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';

describe('AuthController', () => {
  let controller: AuthController;
  const mockAuthService = {
    register: vi.fn(),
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
    }).compile();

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
    const expected = {
      message: 'User registered successfully',
      user: {
        id: '11111111-1111-1111-1111-111111111111',
        name: 'Alice Doe',
        email: 'alice@example.com',
        phone: null,
        role: 'USER',
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    };
    mockAuthService.register.mockResolvedValue(expected);

    const result = await controller.register(dto);
    expect(mockAuthService.register).toHaveBeenCalledWith(dto);
    expect(result).toEqual(expected);
  });
});
