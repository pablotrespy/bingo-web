import { Body, Controller, Delete, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OperationalRoleGuard } from '../auth/operational-role.guard';
import { RoomsService } from './rooms.service';
@Controller('rooms')
@UseGuards(JwtAuthGuard)
export class RoomsController {
  constructor(private readonly service: RoomsService) {}
  @Get('organization/:organizationId') list(@Param('organizationId') organizationId: string) { return this.service.list(organizationId); }
  @Get(':id') findOne(@Param('id') id: string) { return this.service.findOne(id); }
  @Post() @UseGuards(OperationalRoleGuard) create(@Body() body: RoomBody) { return this.service.create(body); }
  @Patch(':id') @UseGuards(OperationalRoleGuard) update(@Param('id') id: string, @Body() body: RoomBody) { return this.service.update(id, body); }
  @Delete(':id') @UseGuards(OperationalRoleGuard) remove(@Param('id') id: string) { return this.service.remove(id); }
}
type RoomBody = {
  organizationId?: string;
  localId?: string;
  name?: string;
  autoStart?: boolean;
  drawIntervalMinutes?: number;
  saleCloseLeadMinutes?: number;
  loadLeadMinutes?: number;
  minScheduleLeadMinutes?: number;
  maxQueueDelayMinutes?: number;
  ballSeconds?: number;
};
