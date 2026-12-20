import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

const MAX_CARD_NUMBER = 1_000_000;
const MAX_ANNOUNCED_CARDS = 6;
const COUNTDOWN_WORDS: Record<number, string> = {
  1: 'uno',
  2: 'dos',
  3: 'tres',
  4: 'cuatro',
  5: 'cinco',
  6: 'seis',
};

/**
 * Anuncia por audio los cartones ganadores.
 *
 * La vista OBS corre dentro de una fuente de navegador de OBS (CEF), que no
 * reproduce `speechSynthesis`. Por eso el audio se sintetiza en el servidor y
 * OBS lo reproduce como un WAV normal, que sí entra en su mezcla.
 */
@Injectable()
export class ObsAudioService {
  private readonly logger = new Logger(ObsAudioService.name);
  private readonly cache = new Map<string, string>();
  private readonly pending = new Map<string, Promise<string>>();
  private directory: string | null = null;
  private voice: string | null | undefined;

  announcement(type: 'line' | 'bingo', cards: number[]) {
    const unique = [...new Set(cards)]
      .filter(
        (value) =>
          Number.isInteger(value) && value > 0 && value <= MAX_CARD_NUMBER,
      )
      .slice(0, MAX_ANNOUNCED_CARDS);
    if (!unique.length) return '';
    const remaining = new Set(cards).size - unique.length;
    const list =
      unique.length === 1
        ? unique[0]
        : `${unique.slice(0, -1).join(', ')} y ${unique[unique.length - 1]}`;
    const label = unique.length === 1 ? 'Cartón ganador' : 'Cartones ganadores';
    const suffix = remaining > 0 ? `, y ${remaining} más` : '';
    return `${label}: ${list}${suffix}.`;
  }

  countdownIntro() {
    return 'El bingo comienza en';
  }

  countdownNumber(value: number) {
    return COUNTDOWN_WORDS[value] ?? '';
  }

  async synthesize(text: string, rate = 0) {
    const key = createHash('sha1')
      .update(`${rate}\n${text}`)
      .digest('hex');
    const cached = this.cache.get(key);
    if (cached) {
      const exists = await fs
        .stat(cached)
        .then((stat) => stat.size > 0)
        .catch(() => false);
      if (exists) return cached;
      this.cache.delete(key);
    }
    const inFlight = this.pending.get(key);
    if (inFlight) return inFlight;
    const job = this.generate(key, text, rate).finally(() => this.pending.delete(key));
    this.pending.set(key, job);
    return job;
  }

  private async generate(key: string, text: string, rate: number) {
    const directory = await this.ensureDirectory();
    const target = join(directory, `${key}.wav`);
    const partial = join(directory, `${key}.${process.pid}.tmp.wav`);
    const voice = await this.selectVoice();
    if (!voice && process.platform !== 'win32') {
      await this.synthesizeWithEspeak(text, partial);
    } else {
      await this.synthesizeWithSapi(text, partial, voice ?? '', rate);
    }
    const size = await fs
      .stat(partial)
      .then((stat) => stat.size)
      .catch(() => 0);
    if (!size) {
      await fs.rm(partial, { force: true }).catch(() => undefined);
      throw new ServiceUnavailableException(
        'No se pudo generar el audio del anuncio',
      );
    }
    await fs.rename(partial, target).catch(async (error) => {
      await fs.rm(partial, { force: true }).catch(() => undefined);
      // Otra instancia pudo ganar la carrera del mismo archivo.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    });
    this.cache.set(key, target);
    return target;
  }

  private async ensureDirectory() {
    if (this.directory) return this.directory;
    const directory = join(tmpdir(), 'bingo-obs-tts');
    await fs.mkdir(directory, { recursive: true });
    this.directory = directory;
    return directory;
  }

  private async selectVoice() {
    if (this.voice !== undefined) return this.voice;
    if (process.platform !== 'win32') {
      this.voice = null;
      return null;
    }
    const script = [
      'Add-Type -AssemblyName System.Speech',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      '$s.GetInstalledVoices() | ForEach-Object { $_.VoiceInfo.Name + "|" + $_.VoiceInfo.Culture }',
    ].join('; ');
    try {
      const { stdout } = await run(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          script,
        ],
        { windowsHide: true, timeout: 15000 },
      );
      const voices = stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [name, culture = ''] = line.split('|');
          return { name: name.trim(), culture: culture.trim() };
        });
      this.voice =
        voices.find((item) => /^es(-|$)/i.test(item.culture))?.name ??
        voices[0]?.name ??
        null;
    } catch (error) {
      this.logger.warn(
        `No se pudo consultar la voz del sistema: ${(error as Error).message}`,
      );
      this.voice = null;
    }
    return this.voice;
  }

  private async synthesizeWithSapi(
    text: string,
    target: string,
    voice: string,
    rate = 0,
  ) {
    const script = [
      '$ErrorActionPreference = "Stop"',
      'Add-Type -AssemblyName System.Speech',
      '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
      'if ($env:TTS_VOICE) { $s.SelectVoice($env:TTS_VOICE) }',
      '$s.Rate = [int]$env:TTS_RATE',
      '$s.Volume = 100',
      '$s.SetOutputToWaveFile($env:TTS_OUT)',
      '$s.Speak($env:TTS_TEXT)',
      '$s.Dispose()',
    ].join('; ');
    try {
      await run(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-Command',
          script,
        ],
        {
          windowsHide: true,
          timeout: 30000,
          env: {
            ...process.env,
            TTS_TEXT: text,
            TTS_OUT: target,
            TTS_VOICE: voice,
            TTS_RATE: String(Math.max(-10, Math.min(10, Math.round(rate)))),
          },
        },
      );
    } catch (error) {
      this.logger.error(
        `No se pudo sintetizar el anuncio: ${(error as Error).message}`,
      );
      throw new ServiceUnavailableException(
        'No se pudo generar el audio del anuncio',
      );
    }
  }

  private async synthesizeWithEspeak(text: string, target: string) {
    for (const binary of ['espeak-ng', 'espeak']) {
      try {
        await run(binary, ['-v', 'es', '-w', target, text], {
          timeout: 15000,
        });
        return;
      } catch {
        // Se prueba el siguiente binario.
      }
    }
    throw new ServiceUnavailableException(
      'No hay un sintetizador de voz disponible para generar el anuncio',
    );
  }
}

