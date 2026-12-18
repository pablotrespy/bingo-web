import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';

/**
 * Valida el token de solo lectura que usan el tablero y la vista OBS.
 * Se comparte entre el estado de OBS y los audios generados para OBS.
 */
export function configuredObsToken() {
  const expected = process.env.OBS_TOKEN ?? '';
  if (!expected) {
    throw new ServiceUnavailableException(
      'OBS no está configurado: falta OBS_TOKEN en el servidor',
    );
  }
  return expected;
}

export function assertObsToken(token: string) {
  const expected = configuredObsToken();
  const provided = Buffer.from(String(token ?? ''));
  const secret = Buffer.from(expected);
  if (
    provided.length !== secret.length ||
    !timingSafeEqual(provided, secret)
  ) {
    throw new UnauthorizedException('Token de OBS inválido');
  }
}
