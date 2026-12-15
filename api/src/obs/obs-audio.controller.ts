import {
  BadRequestException,
  Controller,
  Get,
  Header,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { createReadStream } from 'node:fs';
import { ObsAudioService } from './obs-audio.service';
import { assertObsToken } from './obs-token';

@Controller('obs/audio')
export class ObsAudioController {
  constructor(private readonly audio: ObsAudioService) {}

  @Get('announce')
  @Header('Cache-Control', 'public, max-age=86400')
  async announce(
    @Query('type') type: string,
    @Query('cards') cards: string,
    @Query('n') n: string,
    @Query('token') token?: string,
  ) {
    assertObsToken(token ?? '');

    if (type === 'countdown-intro') {
      const file = await this.audio.synthesize(this.audio.countdownIntro(), 2);
      return new StreamableFile(createReadStream(file), {
        type: 'audio/wav',
        disposition: 'inline',
      });
    }

    if (type === 'countdown') {
      const value = Number(n);
      const text = this.audio.countdownNumber(value);
      if (!text) {
        throw new BadRequestException('El conteo debe estar entre 1 y 5');
      }
      // Un poco más rápido para que cada número quepa dentro del segundo.
      const file = await this.audio.synthesize(text, 4);
      return new StreamableFile(createReadStream(file), {
        type: 'audio/wav',
        disposition: 'inline',
      });
    }

    const prize = type === 'line' || type === 'bingo' ? type : null;
    if (!prize) {
      throw new BadRequestException(
        'El tipo de premio debe ser line, bingo, countdown-intro o countdown',
      );
    }
    const numbers = String(cards ?? '')
      .split(',')
      .map((value) => Number(value.trim()))
      .filter((value) => Number.isInteger(value) && value > 0);
    if (!numbers.length) {
      throw new BadRequestException('Debe indicar al menos un cartón ganador');
    }
    const text = this.audio.announcement(prize, numbers);
    if (!text) {
      throw new BadRequestException('No hay cartones válidos para anunciar');
    }
    const file = await this.audio.synthesize(text);
    return new StreamableFile(createReadStream(file), {
      type: 'audio/wav',
      disposition: 'inline',
    });
  }
}
