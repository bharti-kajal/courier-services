import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { LoginDto } from './dto/login.dto.js';
import { RegisterDto } from './dto/register.dto.js';
import { Registration } from './entities/registration.entity.js';
import type { AuthTokens, JwtPayload } from './interfaces/auth.interface.js';
import {
  hashPassword,
  hashToken,
  verifyPassword,
  verifyTokenHash,
} from './utils/password.util.js';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEFAULT_ACCESS_EXPIRES_IN = '15m';
const DEFAULT_REFRESH_EXPIRES_IN = '7d';

export type PublicRegistration = Omit<
  Registration,
  'password' | 'refreshTokenHash'
>;

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(Registration)
    private readonly registrationRepository: Repository<Registration>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async register(registerDto: RegisterDto): Promise<{
    message: string;
    user: PublicRegistration;
  }> {
    const name = registerDto?.name?.trim();
    const email = registerDto?.email?.trim().toLowerCase();
    const password = registerDto?.password;
    const phone = registerDto?.phone?.trim() || null;

    if (!name) {
      throw new BadRequestException('Name is required');
    }

    if (!email || !EMAIL_PATTERN.test(email)) {
      throw new BadRequestException('A valid email is required');
    }

    if (typeof password !== 'string' || password.length < 8) {
      throw new BadRequestException('Password must be at least 8 characters');
    }

    const existing = await this.registrationRepository.findOne({
      where: { email },
    });

    if (existing) {
      throw new ConflictException('Email is already registered');
    }

    const hashedPassword = await hashPassword(password);

    const registration = this.registrationRepository.create({
      name,
      email,
      password: hashedPassword,
      phone,
      refreshTokenHash: null,
    });

    let saved: Registration;
    try {
      saved = await this.registrationRepository.save(registration);
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException('Email is already registered');
      }
      throw error;
    }

    return {
      message: 'User registered successfully',
      user: this.sanitizeUser(saved),
    };
  }

  async login(loginDto: LoginDto): Promise<
    {
      message: string;
      user: PublicRegistration;
    } & AuthTokens
  > {
    const email = loginDto?.email?.trim().toLowerCase();
    const password = loginDto?.password;

    if (!email || !EMAIL_PATTERN.test(email) || typeof password !== 'string') {
      throw new BadRequestException('Valid email and password are required');
    }

    const registration = await this.registrationRepository
      .createQueryBuilder('registration')
      .addSelect('registration.password')
      .where('registration.email = :email', { email })
      .getOne();

    if (!registration || !registration.isActive) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const isPasswordValid = await verifyPassword(
      password,
      registration.password,
    );

    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const tokens = await this.issueTokens(registration);
    await this.registrationRepository.update(registration.id, {
      refreshTokenHash: hashToken(tokens.refreshToken),
    });

    return {
      message: 'Login successful',
      user: this.sanitizeUser(registration),
      ...tokens,
    };
  }

  async refreshTokens(refreshToken: string): Promise<
    {
      message: string;
    } & AuthTokens
  > {
    if (typeof refreshToken !== 'string' || !refreshToken.trim()) {
      throw new BadRequestException('Refresh token is required');
    }

    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(refreshToken, {
        secret: this.getSecret('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    if (payload.type !== 'refresh') {
      throw new UnauthorizedException('Invalid token type');
    }

    const registration = await this.registrationRepository
      .createQueryBuilder('registration')
      .addSelect('registration.refreshTokenHash')
      .where('registration.id = :id', { id: payload.sub })
      .getOne();

    if (
      !registration ||
      !registration.isActive ||
      !registration.refreshTokenHash ||
      !verifyTokenHash(refreshToken, registration.refreshTokenHash)
    ) {
      throw new UnauthorizedException('Refresh token has been revoked');
    }

    const tokens = await this.issueTokens(registration);
    await this.registrationRepository.update(registration.id, {
      refreshTokenHash: hashToken(tokens.refreshToken),
    });

    return {
      message: 'Tokens refreshed successfully',
      ...tokens,
    };
  }

  async logout(userId: string): Promise<{ message: string }> {
    await this.registrationRepository.update(userId, {
      refreshTokenHash: null,
    });

    return {
      message: 'Logged out successfully',
    };
  }

  validateTokenPayload(payload: JwtPayload): {
    valid: true;
    user: { id: string; email: string; role: string };
  } {
    return {
      valid: true,
      user: {
        id: payload.sub,
        email: payload.email,
        role: payload.role,
      },
    };
  }

  async getProfile(userId: string): Promise<PublicRegistration> {
    const registration = await this.registrationRepository.findOne({
      where: { id: userId },
    });

    if (!registration || !registration.isActive) {
      throw new UnauthorizedException('User not found or inactive');
    }

    return this.sanitizeUser(registration);
  }

  private async issueTokens(registration: Registration): Promise<AuthTokens> {
    const basePayload = {
      sub: registration.id,
      email: registration.email,
      role: registration.role,
    };

    const accessExpiresIn = this.configService.get<string>(
      'JWT_ACCESS_EXPIRES_IN',
      DEFAULT_ACCESS_EXPIRES_IN,
    ) as JwtSignOptions['expiresIn'];
    const refreshExpiresIn = this.configService.get<string>(
      'JWT_REFRESH_EXPIRES_IN',
      DEFAULT_REFRESH_EXPIRES_IN,
    ) as JwtSignOptions['expiresIn'];

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        { ...basePayload, type: 'access' } satisfies JwtPayload,
        {
          secret: this.getSecret('JWT_ACCESS_SECRET'),
          expiresIn: accessExpiresIn,
        },
      ),
      this.jwtService.signAsync(
        { ...basePayload, type: 'refresh' } satisfies JwtPayload,
        {
          secret: this.getSecret('JWT_REFRESH_SECRET'),
          expiresIn: refreshExpiresIn,
        },
      ),
    ]);

    return { accessToken, refreshToken };
  }

  private getSecret(key: 'JWT_ACCESS_SECRET' | 'JWT_REFRESH_SECRET'): string {
    const secret = this.configService.get<string>(key);
    if (!secret) {
      throw new Error(`Missing required environment variable: ${key}`);
    }
    return secret;
  }

  private sanitizeUser(registration: Registration): PublicRegistration {
    const { password: _password, refreshTokenHash: _refresh, ...user } =
      registration;
    return user;
  }

  private isUniqueViolation(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) {
      return false;
    }
    const driverError = error.driverError as { code?: string } | undefined;
    return driverError?.code === '23505';
  }
}
