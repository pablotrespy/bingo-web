import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { UsersService } from './users.service';

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(private readonly service: UsersService) {}
  @Get() list(@Query('organizationId') organizationId?: string) { return this.service.list(organizationId); }
  @Patch(':id/status') setStatus(@Req() request: { user: { sub?: string; roles?: string[] } }, @Param('id') id: string, @Body() body: { isActive?: boolean }) { return this.service.setActive(id, body.isActive, request.user); }
  @Post() create(@Req() request: { user: { roles?: string[] } }, @Body() body: { fullName?: string; identification?: string; email?: string; organizationId?: string; roleCode?: string; salesPointId?: string }) { return this.service.create(body, request.user?.roles ?? []); }
}
