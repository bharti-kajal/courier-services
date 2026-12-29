import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class RegisterDto {
  @ApiProperty({ example: 'Alice Doe', description: 'Full name of the user' })
  name: string;

  @ApiProperty({
    example: 'alice@example.com',
    description: 'Unique email address',
  })
  email: string;

  @ApiProperty({
    example: 'strongpassword',
    minLength: 8,
    description: 'Password (minimum 8 characters)',
  })
  password: string;

  @ApiPropertyOptional({
    example: '9999999999',
    description: 'Optional phone number',
  })
  phone?: string;
}
