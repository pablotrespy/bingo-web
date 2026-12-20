import { Inject, Injectable, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(
    @Inject(PG_POOL) private readonly pool: Pool,
    private readonly jwtService: JwtService,
  ) {}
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
    await this.pool.query(`CREATE TABLE IF NOT EXISTS sales_points (id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT, public_code char(6) UNIQUE NOT NULL, name text NULL, phone text NULL, email text NULL, address text NULL, postal_code text NULL, is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`);
    this.schemaReady = true;
  }

  async login(email: string, password: string) {
    const normalizedEmail = email?.trim().toLowerCase();
    await this.prepare();

    const result = await this.pool.query(
      `
      SELECT
        u.id,
        u.email,
        u.full_name,
        u.password_hash,
        u.is_active,
        u.must_change_password,
        u.sales_point_id,
        COALESCE(sp.organization_id, (
          SELECT m.organization_id
          FROM memberships m
          WHERE m.user_id = u.id
          ORDER BY m.created_at ASC
          LIMIT 1
        )) AS "organizationId",
        COALESCE(
          ARRAY(
            SELECT DISTINCT r.code
            FROM user_platform_roles upr
            INNER JOIN roles r ON r.id = upr.role_id
            WHERE upr.user_id = u.id
          ),
          ARRAY[]::text[]
        )
        ||
        COALESCE(
          ARRAY(
            SELECT DISTINCT r.code
            FROM memberships m
            INNER JOIN membership_roles mr ON mr.membership_id = m.id
            INNER JOIN roles r ON r.id = mr.role_id
            WHERE m.user_id = u.id
          ),
          ARRAY[]::text[]
        ) AS roles
      FROM users u
      LEFT JOIN sales_points sp ON sp.id=u.sales_point_id
      WHERE LOWER(u.email) = $1
      LIMIT 1
      `,
      [normalizedEmail],
    );

    const user = result.rows[0];

    if (!user) {
      throw new UnauthorizedException('Credenciales invalidas');
    }

    if (!user.is_active) {
      throw new UnauthorizedException('Usuario inactivo');
    }

    const validPassword = await bcrypt.compare(password, user.password_hash);

    if (!validPassword) {
      throw new UnauthorizedException('Credenciales invalidas');
    }

    const payload = {
      sub: user.id,
      email: user.email,
      roles: user.roles ?? [],
      salesPointId: user.sales_point_id ?? null,
      organizationId: user.organizationId ?? null,
      mustChangePassword: user.must_change_password ?? false,
    };

    return {
      accessToken: await this.jwtService.signAsync(payload),
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        roles: user.roles ?? [],
        salesPointId: user.sales_point_id ?? null,
        organizationId: user.organizationId ?? null,
        mustChangePassword: user.must_change_password ?? false,
      },
    };
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    if (!newPassword || newPassword.length < 8) {
      throw new UnauthorizedException('La nueva contraseña debe tener al menos 8 caracteres');
    }
    await this.prepare();
    const result = await this.pool.query('SELECT password_hash FROM users WHERE id = $1 AND is_active = true', [userId]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(currentPassword ?? '', user.password_hash))) {
      throw new UnauthorizedException('La contraseña actual no es correcta');
    }
    const passwordHash = await bcrypt.hash(newPassword, 12);
    await this.pool.query('UPDATE users SET password_hash = $1, must_change_password = false, updated_at = now() WHERE id = $2', [passwordHash, userId]);
    return { message: 'Contraseña actualizada correctamente' };
  }
}
