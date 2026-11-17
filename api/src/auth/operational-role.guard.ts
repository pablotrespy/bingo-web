import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

@Injectable()
export class OperationalRoleGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const user = context.switchToHttp().getRequest().user;
    const allowed = ['ORG_ADMIN', 'OPERA_ADMIN', 'INGENIERIA', 'SUPER_ADMIN'];
    if (!user?.roles?.some((role: string) => allowed.includes(role))) throw new ForbiddenException('Permiso insuficiente para administrar salas');
    return true;
  }
}
