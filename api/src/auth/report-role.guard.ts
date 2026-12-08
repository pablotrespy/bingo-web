import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

@Injectable()
export class ReportRoleGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const user = context.switchToHttp().getRequest().user;
    const allowed = ['INGENIERIA', 'SUPER_ADMIN', 'ORG_ADMIN'];
    if (!user?.roles?.some((role: string) => allowed.includes(role))) throw new ForbiddenException('Permiso insuficiente para consultar esta planilla');
    return true;
  }
}
