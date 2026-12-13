import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { DrawEngineService } from './draw-engine.service';

@Controller('draws')
@UseGuards(JwtAuthGuard)
export class DrawsController {
  constructor(private readonly engine: DrawEngineService) {}

  /** Estado del motor automático: qué está al aire y qué sigue por sala. */
  @Get('engine')
  overview() {
    return this.engine.overview();
  }
}
