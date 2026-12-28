import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AddVaultResourceDto } from './dto/add-vault-resource.dto';
import { SupplyAgentService } from './supply-agent.service';

@Controller('supply')
@UseGuards(AuthGuard('jwt'))
export class SupplyCoreController {
  constructor(private readonly agent: SupplyAgentService) {}

  @Get('vault/status')
  status() {
    return this.agent.status();
  }

  @Post('vault/resource')
  addResource(@Body() body: AddVaultResourceDto) {
    return this.agent.addResource(
      body.provider,
      body.resourceType,
      body.label,
      body.payload,
    );
  }
}
