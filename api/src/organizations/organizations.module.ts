import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { OrganizationsController } from './organizations.controller';
import { PublicOrganizationsController } from './public-organizations.controller';
import { OrganizationsService } from './organizations.service';
import { PlatformRoleGuard } from '../auth/platform-role.guard';

@Module({ imports: [JwtModule.register({ secret: process.env.JWT_SECRET, signOptions: { expiresIn: '8h' } })], controllers: [OrganizationsController, PublicOrganizationsController], providers: [OrganizationsService, PlatformRoleGuard] })
export class OrganizationsModule {}
