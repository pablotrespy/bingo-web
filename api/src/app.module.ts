import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { UsersModule } from './users/users.module';
import { LocalsModule } from './locals/locals.module';
import { RoomsModule } from './rooms/rooms.module';
import { GamesModule } from './games/games.module';
import { CustomersModule } from './customers/customers.module';
import { CashierModule } from './cashier/cashier.module';
import { SalesPointsModule } from './sales-points/sales-points.module';
import { ObsModule } from './obs/obs.module';
import { DrawsModule } from './draws/draws.module';
import { DbModule } from './db/db.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';

@Module({
  imports: [DbModule, AuthModule, OrganizationsModule, UsersModule, LocalsModule, RoomsModule, GamesModule, CustomersModule, CashierModule, SalesPointsModule, ObsModule, DrawsModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
