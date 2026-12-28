import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { CrmService } from './crm.service';
import { CreateLeadDto } from './dto/create-lead.dto';
import { PatchLeadDto } from './dto/patch-lead.dto';

@Controller('leads')
@UseGuards(AuthGuard('jwt'))
export class CrmController {
  constructor(private readonly crm: CrmService) {}

  @Post()
  create(@Body() dto: CreateLeadDto) {
    return this.crm.create(dto);
  }

  @Get()
  findAll() {
    return this.crm.findAll();
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.crm.findOne(id);
  }

  @Patch(':id')
  patch(@Param('id') id: string, @Body() dto: PatchLeadDto) {
    return this.crm.patch(id, dto);
  }
}
