import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest();
    const authorizationToken = request.headers.authorization?.replace(/^Bearer\s+/i, '');
    const cookieHeader = String(request.headers.cookie ?? '');
    const cookieToken = cookieHeader.match(/(?:^|;\s*)bingo_session=([^;]+)/)?.[1];
    const token = authorizationToken || (cookieToken ? decodeURIComponent(cookieToken) : undefined);
    if (!token) throw new UnauthorizedException('Sesión requerida');
    try { request.user = await this.jwt.verifyAsync(token); return true; }
    catch { throw new UnauthorizedException('Sesión inválida o vencida'); }
  }
}
