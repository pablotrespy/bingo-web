import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

@Injectable()
export class UsersService implements OnModuleInit {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}
  private schemaReady = false;
  private schemaPromise: Promise<void> | null = null;

  async onModuleInit() { await this.prepare(); }

  private async prepare() {
    if (this.schemaReady) return;
    if (this.schemaPromise) return this.schemaPromise;
    this.schemaPromise = this.prepareInternal().finally(() => { this.schemaPromise = null; });
    return this.schemaPromise;
  }

  private async prepareInternal() {
    await this.pool.query(`UPDATE roles SET code='OPERA_ADMIN', name='OPERA_ADMIN' WHERE code='SUPERVISOR'`);
    await this.pool.query(`UPDATE roles SET code='LOCAL_ADMIN', name='LOCAL_ADMIN' WHERE code='SALA_ADMIN'`);
    await this.pool.query(`CREATE SEQUENCE IF NOT EXISTS user_public_code_seq START 1`);
    await this.pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_protected boolean NOT NULL DEFAULT false`);
    await this.pool.query(`UPDATE users SET public_code=lpad(nextval('user_public_code_seq')::text,6,'0') WHERE public_code IS NULL`);
    this.schemaReady = true;
  }
  async list(organizationId?: string) {
    await this.prepare();
    const result = await this.pool.query(`
      SELECT u.id, u.public_code AS "publicCode", u.full_name AS "fullName",
             u.identification, u.email, u.is_active AS "isActive",
             u.is_protected AS "isProtected",
             o.id AS "organizationId", o.name AS "organizationName",
             r.code AS "roleCode"
      FROM users u
      INNER JOIN memberships m ON m.user_id=u.id
      INNER JOIN organizations o ON o.id=m.organization_id
      INNER JOIN membership_roles mr ON mr.membership_id=m.id
      INNER JOIN roles r ON r.id=mr.role_id
      WHERE r.scope_type IN ('ORGANIZATION', 'LOCAL') AND ($1::uuid IS NULL OR m.organization_id=$1::uuid)
      ORDER BY u.created_at DESC
    `, [organizationId || null]);
    return result.rows;
  }
  async setActive(id: string, isActive: boolean | undefined, actor: { sub?: string; roles?: string[] }) {
    if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new BadRequestException('Usuario inválido');
    if (typeof isActive !== 'boolean') throw new BadRequestException('Estado inválido');
    const actorRoles = actor.roles ?? [];
    const isPlatform = actorRoles.includes('INGENIERIA') || actorRoles.includes('SUPER_ADMIN');
    const isOrgAdmin = actorRoles.includes('ORG_ADMIN');
    if (!isPlatform && !isOrgAdmin) throw new ForbiddenException('Permiso insuficiente para administrar usuarios');
    if (!actor.sub) throw new ForbiddenException('Sesión inválida');
    if (actor.sub === id) throw new ForbiddenException('No puede cambiar el estado de su propio usuario');
    await this.prepare();
    const target = await this.pool.query(`
      SELECT u.id,u.is_active AS "isActive",u.is_protected AS "isProtected",
             EXISTS(
               SELECT 1 FROM user_platform_roles upr
               INNER JOIN roles r ON r.id=upr.role_id
               WHERE upr.user_id=u.id AND r.code IN ('INGENIERIA','SUPER_ADMIN')
             ) AS "isPlatformUser",
             ARRAY(
               SELECT m.organization_id FROM memberships m
               WHERE m.user_id=u.id AND m.status='ACTIVE'
             ) AS "organizationIds"
      FROM users u
      WHERE u.id=$1
    `, [id]);
    if (!target.rowCount) throw new NotFoundException('Usuario no encontrado');
    const targetUser = target.rows[0];
    if (targetUser.isPlatformUser) throw new ForbiddenException('No se puede modificar un usuario de plataforma');
    if (targetUser.isProtected) throw new ForbiddenException('Este usuario está protegido y no puede ser activado ni desactivado');
    if (!isPlatform) {
      const adminOrgs = await this.pool.query(`
        SELECT DISTINCT m.organization_id
        FROM memberships m
        INNER JOIN membership_roles mr ON mr.membership_id=m.id
        INNER JOIN roles r ON r.id=mr.role_id
        WHERE m.user_id=$1 AND r.code='ORG_ADMIN' AND m.status='ACTIVE'
      `, [actor.sub]);
      const allowedOrganizations = new Set(adminOrgs.rows.map((row) => row.organization_id as string));
      const targetOrganizations = (targetUser.organizationIds ?? []) as string[];
      if (!targetOrganizations.some((organizationId) => allowedOrganizations.has(organizationId))) throw new ForbiddenException('Solo puede administrar usuarios de su organización');
    }
    const result = await this.pool.query(`
      UPDATE users SET is_active=$2, updated_at=now() WHERE id=$1
      RETURNING id, public_code AS "publicCode", full_name AS "fullName", email, is_active AS "isActive", is_protected AS "isProtected"
    `, [id, isActive]);
    return result.rows[0];
  }
  async create(input: { fullName?: string; identification?: string; email?: string; organizationId?: string; roleCode?: string; salesPointId?: string }, actorRoles: string[] = []) {
    const allowed = ['ORG_ADMIN', 'OPERA_ADMIN', 'VENTA_CAJA', 'AUDITOR', 'LOCAL_ADMIN', 'MARKETING_COMERCIAL', 'CAJERO_VENDEDOR'];
    const roleCode = input.roleCode || 'ORG_ADMIN';
    if (!allowed.includes(roleCode)) throw new BadRequestException('Rol no permitido');
    if (actorRoles.includes('OPERA_ADMIN') && !['OPERA_ADMIN', 'VENTA_CAJA', 'LOCAL_ADMIN'].includes(roleCode)) {
      throw new BadRequestException('OPERA_ADMIN solo puede crear usuarios OPERA_ADMIN, VENTA_CAJA o LOCAL_ADMIN');
    }
    const isPlatformAdmin = actorRoles.some((role) => ['INGENIERIA', 'SUPER_ADMIN'].includes(role));
    const isOrgAdmin = actorRoles.includes('ORG_ADMIN');
    const isOperaAdmin = actorRoles.includes('OPERA_ADMIN');
    if (roleCode === 'ORG_ADMIN' && !isPlatformAdmin && !isOrgAdmin) throw new BadRequestException('Permiso insuficiente para crear ORG_ADMIN');
    if (roleCode !== 'ORG_ADMIN' && !isPlatformAdmin && !isOrgAdmin && !isOperaAdmin) throw new BadRequestException('Permiso insuficiente');
    const id = randomUUID(); const temporaryPassword = randomBytes(18).toString('base64url'); const email = input.email?.trim().toLowerCase() || `pending-${id.slice(0,8)}@local.bingo-web`; const client = await this.pool.connect();
    try { await client.query('BEGIN'); await this.prepare(); await client.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS sales_point_id uuid NULL`); const user = await client.query(`INSERT INTO users (id,public_code,email,full_name,identification,password_hash,is_active,must_change_password,sales_point_id,created_at,updated_at) VALUES ($1,lpad(nextval('user_public_code_seq')::text,6,'0'),$2,$3,$4,$5,true,true,$6,now(),now()) RETURNING id,public_code AS "publicCode",full_name AS "fullName",identification,email,is_active AS "isActive",sales_point_id AS "salesPointId"`, [id,email,input.fullName?.trim()||'Usuario pendiente',input.identification?.trim()||null,await bcrypt.hash(temporaryPassword,12),input.salesPointId||null]); if(input.organizationId){const m=await client.query(`INSERT INTO memberships (id,user_id,organization_id,status,created_at,updated_at) VALUES(gen_random_uuid(),$1,$2,'ACTIVE',now(),now()) RETURNING id`,[id,input.organizationId]); await client.query(`INSERT INTO roles (id,code,name,description,scope_type,is_system) VALUES (gen_random_uuid(),$1,$2,$3,$4,true) ON CONFLICT (code) DO NOTHING`,[roleCode,roleCode,`Rol ${roleCode}`,'ORGANIZATION']); const r=await client.query(`SELECT id FROM roles WHERE code=$1`,[roleCode]); if(!r.rowCount) throw new BadRequestException(`No se pudo preparar el rol ${roleCode}`); await client.query(`INSERT INTO membership_roles(membership_id,role_id) VALUES($1,$2) ON CONFLICT DO NOTHING`,[m.rows[0].id,r.rows[0].id]);} await client.query('COMMIT'); return { ...user.rows[0], roleCode, temporaryPassword }; } catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();}
  }
}
