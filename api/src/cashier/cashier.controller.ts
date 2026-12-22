import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CashierService } from './cashier.service';

type AuthUser = { sub?: string; roles?: Array<string | { code?: string }> };
const authOf = (req: Request) => {
  const user = (req as Request & { user?: AuthUser }).user;
  return {
    sub: String(user?.sub ?? ''),
    roles: (user?.roles ?? []).map((role) => typeof role === 'string' ? role : role.code ?? ''),
  };
};

@Controller('cashier')
@UseGuards(JwtAuthGuard)
export class CashierController {
  constructor(private readonly service: CashierService) {}
  @Post('locals/:localId/shifts') open(@Param('localId') localId: string, @Req() req: Request) { return this.service.open(localId, authOf(req).sub); }
  @Get('locals/:localId/shifts/current') current(@Param('localId') localId: string, @Req() req: Request) { return this.service.current(localId, authOf(req).sub); }
  @Get('locals/:localId/sales/detail') detail(@Param('localId') localId: string, @Query('from') from: string, @Query('to') to: string, @Query('identification') identification: string | undefined, @Req() req: Request) { return this.service.detail(localId, from, to, identification, authOf(req)); }
  @Get('sales/:saleCode/ticket') ticket(@Param('saleCode') saleCode: string, @Req() req: Request) { return this.service.ticket(saleCode, authOf(req)); }
  @Post('sales-points/shifts') openSalesPoint(@Req() req: Request) { return this.service.openAtSalesPoint(authOf(req).sub); }
  @Get('sales-points/shifts/current') currentSalesPoint(@Query('salesPointId') salesPointId: string | undefined, @Req() req: Request) { return this.service.currentAtSalesPoint(authOf(req).sub, salesPointId, authOf(req).roles); }
  @Get('sales-points/:salesPointId/sales/detail') detailSalesPoint(@Param('salesPointId') salesPointId: string, @Query('from') from: string, @Query('to') to: string, @Query('identification') identification: string | undefined, @Req() req: Request) { return this.service.detailBySalesPoint(salesPointId, from, to, identification, authOf(req)); }
  @Get('shifts/:id/summary') summary(@Param('id') id: string, @Req() req: Request) { return this.service.summary(id, authOf(req)); }
  @Patch('shifts/:id/close') close(@Param('id') id: string, @Body() body: { notes?: string }, @Req() req: Request) { return this.service.close(id, authOf(req).sub, body.notes); }
}
