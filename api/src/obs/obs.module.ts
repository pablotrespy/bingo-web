import { Module } from '@nestjs/common';
import { GamesModule } from '../games/games.module';
import { ObsAudioController } from './obs-audio.controller';
import { ObsAudioService } from './obs-audio.service';
import { ObsController } from './obs.controller';
import { ObsService } from './obs.service';

@Module({
  imports: [GamesModule],
  controllers: [ObsController, ObsAudioController],
  providers: [ObsService, ObsAudioService],
})
export class ObsModule {}
