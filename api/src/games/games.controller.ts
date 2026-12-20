import { Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { configuredObsToken } from '../obs/obs-token';
import { CardsService } from './cards.service';
import { GamesService } from './games.service';

@Controller('games')
@UseGuards(JwtAuthGuard)
export class GamesController {
  constructor(private readonly service: GamesService, private readonly cardsService: CardsService) {}
  @Get('organization/:organizationId') listOrganization(@Param('organizationId') id: string, @Query('limit') limit?: string, @Query('status') status?: string, @Query('from') from?: string, @Query('to') to?: string) { return this.service.listOrganization(id, { limit: limit ? Number(limit) : undefined, status, from, to }); }
  @Get('local/:localId/active-draw') activeLocalDraw(@Param('localId') id: string) { return this.service.activeLocalDraw(id); }
  @Post('local/:localId/active-draw') selectLocalDraw(@Param('localId') localId: string, @Body() body: { gameId?: string }) { return this.service.selectLocalDraw(localId, body.gameId); }
  @Delete('local/:localId/active-draw') clearLocalDraw(@Param('localId') localId: string, @Body() body: { gameId?: string }) { return this.service.clearLocalDraw(localId, body.gameId); }
  @Get('local/:localId') listLocal(@Param('localId') id: string, @Query('limit') limit?: string, @Query('status') status?: string, @Query('from') from?: string, @Query('to') to?: string) { return this.service.listLocal(id, { limit: limit ? Number(limit) : undefined, status, from, to }); }
  @Get('sales-point/:salesPointId') listSalesPoint(@Param('salesPointId') id: string, @Query('limit') limit?: string, @Query('status') status?: string, @Query('from') from?: string, @Query('to') to?: string) { return this.service.listSalesPoint(id, { limit: limit ? Number(limit) : undefined, status, from, to }); }
  @Get('winners/report') winnersReport(@Query('salesPointId') salesPointId: string | undefined, @Query('from') from: string, @Query('to') to: string, @Query('organizationId') organizationId: string | undefined, @Req() req: Request) { const user = (req as Request & { user?: { sub?: string; roles?: string[] } }).user; return this.service.listWinnersReport(salesPointId, from, to, organizationId, user); }
  @Post('winners/payments') payWinners(@Body() body: { salesPointId?: string; items?: Array<{ gamePublicCode?: string; prizeType?: string; cardNumber?: number; customerDocument?: string }> }, @Req() req: Request) { const user = (req as Request & { user?: { sub?: string; roles?: string[] } }).user; const allowed = ['ORG_ADMIN', 'OPERA_ADMIN', 'VENTA_CAJA', 'CAJERO_VENDEDOR', 'INGENIERIA', 'SUPER_ADMIN']; if (!user?.roles?.some((role) => allowed.includes(role))) throw new ForbiddenException('No tiene permiso para pagar premios'); return this.service.payWinners(body.items ?? [], String(user?.sub ?? ''), body.salesPointId); }
  @Post() create(@Body() body: Record<string, unknown>) { return this.service.create(body); }
  @Post(':id/generate-cards') generateCards(@Param('id') id: string) { return this.cardsService.generate(id); }
  @Get(':id') get(@Param('id') id: string) { return this.service.get(id); }
  @Get(':id/obs-url') async obsUrl(@Param('id') id: string) { const game = await this.service.get(id); return { url: `/obs?room=${encodeURIComponent(String(game.roomId ?? ''))}&token=${encodeURIComponent(configuredObsToken())}` }; }
  @Get(':id/replay-url') async replayUrl(@Param('id') id: string) { const game = await this.service.get(id); return { url: `/obs?replay=${encodeURIComponent(id)}&room=${encodeURIComponent(String(game.roomId ?? ''))}&token=${encodeURIComponent(configuredObsToken())}` }; }
  @Get(':id/inventory') inventory(@Param('id') id: string) { return this.service.inventory(id); }
  @Get(':id/sales') sales(@Param('id') id: string) { return this.service.listSales(id); }
  @Get(':id/cards') cards(@Param('id') id: string) { return this.service.listCards(id); }
  @Get(':id/winner-cards') winnerCards(@Param('id') id: string) { return this.service.listWinnerCards(id); }
  @Get(':id/winners') winners(@Param('id') id: string) { return this.service.listWinners(id); }
  @Post(':id/winners') registerWinners(@Param('id') id: string, @Body() body: { prizeType?: string; cards?: number[]; bp?: number | null; bc?: number | null; calledNumbers?: number[] }) { return this.service.registerWinners(id, body); }
  @Get(':id/draw') state(@Param('id') id: string) { return this.service.drawState(id); }
  @Post(':id/draw') updateDraw(@Param('id') id: string, @Body() body: { started?: boolean; finished?: boolean; current?: number | null; calledNumbers?: number[]; lineBp?: number | null; lineBc?: number | null; bingoBp?: number | null; bingoBc?: number | null }) { return this.service.updateDraw(id, body); }
  @Post(':id/sell') sell(@Param('id') id: string, @Body() body: { quantity?: number; saleMode?: 'carton'|'mediaSerie'|'serie'; customerId?: string; document?: string; cashierShiftId?: string }, @Req() req: Request) { return this.service.sell(id, { ...body, sellerUserId: String((req as Request & { user?: { sub?: string } }).user?.sub ?? '') }); }
  @Patch(':id') update(@Param('id') id: string, @Body() body: { saleCloseAt?: string; bingoAt?: string }) { return this.service.update(id, body); }
  @Post(':id/force-start') forceStart(@Param('id') id: string, @Body() body: { localId?: string; replace?: boolean }) { return this.service.forceStart(id, body); }
  @Post(':id/archive') archive(@Param('id') id: string) { return this.service.archiveGame(id); }
  @Post(':id/cancel') cancel(@Param('id') id: string) { return this.service.cancel(id); }
  @Delete(':id') remove(@Param('id') id: string) { return this.service.remove(id); }
}
