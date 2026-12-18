import { Controller, Get, Param, Query } from '@nestjs/common';
import { ObsService } from './obs.service';

@Controller('obs')
export class ObsController {
  constructor(private readonly service: ObsService) {}

  @Get('local/:localId')
  local(@Param('localId') localId: string, @Query('token') token?: string) {
    return this.service.localState(localId, token ?? '');
  }

  @Get('room/:roomId')
  room(@Param('roomId') roomId: string, @Query('token') token?: string) {
    return this.service.roomState(roomId, token ?? '');
  }

  @Get('replay/:gameId')
  replay(@Param('gameId') gameId: string, @Query('token') token?: string) {
    return this.service.replayState(gameId, token ?? '');
  }
}
