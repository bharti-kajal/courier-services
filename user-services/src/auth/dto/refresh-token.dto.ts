import { ApiProperty } from '@nestjs/swagger';

export class RefreshTokenDto {
  @ApiProperty({
    description: 'Valid refresh JWT issued by /auth/login or /auth/refresh',
  })
  refreshToken: string;
}
