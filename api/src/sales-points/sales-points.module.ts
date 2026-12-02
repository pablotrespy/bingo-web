import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OperationalRoleGuard } from '../auth/operational-role.guard';
import { SalesPointsController } from './sales-points.controller';
import { SalesPointsService } from './sales-points.service';

@Module({ imports: [JwtModule.register({ secret: process.env.JWT_SECRET })], controllers: [SalesPointsController], providers: [SalesPointsService, JwtAuthGuard, OperationalRoleGuard] })
export class SalesPointsModule {}
