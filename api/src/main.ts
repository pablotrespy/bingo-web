import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import type { NextFunction, Request, Response } from 'express';

async function bootstrap() {
  if (process.env.NODE_ENV === 'production') {
    const required = ['DATABASE_URL', 'JWT_SECRET', 'OBS_TOKEN', 'CORS_ORIGINS'];
    const missing = required.filter((name) => !process.env[name]?.trim());
    if (missing.length) throw new Error(`Faltan variables de producción: ${missing.join(', ')}`);
    if ((process.env.JWT_SECRET?.length ?? 0) < 32) throw new Error('JWT_SECRET debe tener al menos 32 caracteres');
    if ((process.env.OBS_TOKEN?.length ?? 0) < 24) throw new Error('OBS_TOKEN debe tener al menos 24 caracteres');
  }
  const app = await NestFactory.create(AppModule);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: true } }));
  const corsOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:3000,http://localhost:3001')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (process.env.NODE_ENV === 'production' && corsOrigins.length === 0) throw new Error('CORS_ORIGINS no puede estar vacío en producción');
  app.enableCors({ origin: corsOrigins, credentials: true });
  app.use((request: Request, response: Response, next: NextFunction) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (process.env.NODE_ENV === 'production') response.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
  const buckets = new Map<string, { startedAt: number; count: number }>();
  app.use((request: Request, response: Response, next: NextFunction) => {
    const now = Date.now();
    const windowMs = request.path === '/auth/login' ? 15 * 60 * 1000 : 60 * 1000;
    const limit = request.path === '/auth/login' ? 10 : 300;
    const key = `${request.ip}:${request.path === '/auth/login' ? 'login' : 'api'}`;
    const bucket = buckets.get(key);
    if (!bucket || now - bucket.startedAt >= windowMs) buckets.set(key, { startedAt: now, count: 1 });
    else { bucket.count += 1; if (bucket.count > limit) { response.status(429).json({ message: 'Demasiadas solicitudes. Intenta nuevamente más tarde.' }); return; } }
    next();
  });
  await app.listen(process.env.PORT ?? 3000);
}
bootstrap();
