import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AiService } from './ai.service';
import { CreateChatDto } from './dto/chat.dto';

@Controller('ai')
@UseGuards(AuthGuard('jwt'))
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Post('chat')
  chat(@Body() dto: CreateChatDto) {
    return this.ai.chat(dto);
  }

  @Post('session')
  session() {
    return this.ai.session();
  }
}
