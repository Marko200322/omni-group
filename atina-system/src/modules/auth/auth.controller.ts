import { Body, Controller, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { assertAuthRateLimit } from '../../internal/assert-auth-rate-limit';
import { Public } from './decorators/public.decorator';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  register(@Req() req: Request, @Body() dto: RegisterDto) {
    assertAuthRateLimit(req);
    return this.auth.register(dto);
  }

  @Public()
  @Post('login')
  login(@Req() req: Request, @Body() dto: LoginDto) {
    assertAuthRateLimit(req);
    return this.auth.login(dto);
  }
}
