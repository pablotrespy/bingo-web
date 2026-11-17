import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PlatformRoleGuard } from '../auth/platform-role.guard';
import { LocalsService } from './locals.service';

@Controller('locals')
@UseGuards(JwtAuthGuard)
export class LocalsController {
  constructor(private readonly service: LocalsService) {}
  @Get('organization/:organizationId') list(@Param('organizationId') organizationId: string) { return this.service.list(organizationId); }
  @Post() @UseGuards(PlatformRoleGuard) create(@Body() body: { organizationId?: string; name?: string; address?: string; postalCode?: string; phone?: string; email?: string; isActive?: boolean }) { return this.service.create(body); }
  @Patch(':id/status') @UseGuards(PlatformRoleGuard) updateStatus(@Param('id') id: string, @Body() body: { isActive?: boolean }) { return this.service.updateStatus(id, body.isActive !== false); }
}
