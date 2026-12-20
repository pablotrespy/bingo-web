import { Body, Controller, Delete, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OperationalRoleGuard } from '../auth/operational-role.guard';
import { SalesPointsService } from './sales-points.service';

@Controller('sales-points')
@UseGuards(JwtAuthGuard)
export class SalesPointsController {
  constructor(private readonly service: SalesPointsService) {}
  @Get('organization/:organizationId') list(@Param('organizationId') organizationId: string, @Req() req: Request) { const user = (req as Request & { user?: { sub?: string; roles?: string[] } }).user; return this.service.list(organizationId, user); }
  @Post() @UseGuards(OperationalRoleGuard) create(@Body() body: { organizationId?: string; name?: string; phone?: string; email?: string; address?: string; postalCode?: string }) { return this.service.create(body); }
  @Get(':id/rooms') listRooms(@Param('id') id: string, @Req() req: Request) { const user = (req as Request & { user?: { sub?: string; roles?: string[] } }).user; return this.service.listRooms(id, user); }
  @Post(':id/rooms') @UseGuards(OperationalRoleGuard) assignRoom(@Param('id') id: string, @Body() body: { roomId?: string }) { return this.service.assignRoom(id, body.roomId ?? ''); }
  @Delete(':id/rooms/:roomId') @UseGuards(OperationalRoleGuard) unassignRoom(@Param('id') id: string, @Param('roomId') roomId: string) { return this.service.unassignRoom(id, roomId); }
  @Patch(':id') @UseGuards(OperationalRoleGuard) update(@Param('id') id: string, @Body() body: { name?: string; phone?: string; email?: string; address?: string; postalCode?: string; isActive?: boolean }) { return this.service.update(id, body); }
}
