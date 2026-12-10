import { Module } from '@nestjs/common';
import { GamesModule } from '../games/games.module';
import { ObsController } from './obs.controller';
import { ObsService } from './obs.service';

@Module({
  imports: [GamesModule],
  controllers: [ObsController],
  providers: [ObsService],
})
export class ObsModule {}
