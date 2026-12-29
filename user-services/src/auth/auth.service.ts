import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes, scrypt as scryptCallback } from 'node:crypto';
import { promisify } from 'node:util';
import { QueryFailedError, Repository } from 'typeorm';
import { RegisterDto } from './dto/register.dto.js';
import { Registration } from './entities/registration.entity.js';

const scrypt = promisify(scryptCallback);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type PublicRegistration = Omit<Registration, 'password'>;

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(Registration)
    private readonly registrationRepository: Repository<Registration>,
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

    const hashedPassword = await this.hashPassword(password);

    const registration = this.registrationRepository.create({
      name,
      email,
      password: hashedPassword,
      phone,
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

    const { password: _, ...user } = saved;

    return {
      message: 'User registered successfully',
      user,
    };
  }

  private async hashPassword(password: string): Promise<string> {
    const salt = randomBytes(16).toString('hex');
    const derivedKey = (await scrypt(password, salt, 64)) as Buffer;
    return `${salt}:${derivedKey.toString('hex')}`;
  }

  private isUniqueViolation(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) {
      return false;
    }
    const driverError = error.driverError as { code?: string } | undefined;
    return driverError?.code === '23505';
  }
}
