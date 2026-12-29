import { ApiProperty } from '@nestjs/swagger';

export class LoginDto {
  @ApiProperty({
    example: 'alice@example.com',
    description: 'Registered email address',
  })
  email: string;

  @ApiProperty({
    example: 'strongpassword',
    description: 'Account password',
  })
  password: string;
}
