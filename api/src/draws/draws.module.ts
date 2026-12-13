import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { GamesModule } from '../games/games.module';
import { RoomsModule } from '../rooms/rooms.module';
import { DrawEngineService } from './draw-engine.service';
import { DrawsController } from './draws.controller';

@Module({
  imports: [
    JwtModule.register({ secret: process.env.JWT_SECRET }),
    GamesModule,
    RoomsModule,
  ],
  controllers: [DrawsController],
  providers: [DrawEngineService, JwtAuthGuard],
  exports: [DrawEngineService],
})
export class DrawsModule {}
