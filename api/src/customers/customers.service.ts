import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

@Injectable()
export class CustomersService implements OnModuleInit {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}
  private schemaReady = false;

  async onModuleInit() {
    await this.prepare();
  }

  private async prepare() {
    if (this.schemaReady) return;
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS customers (id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT, full_name text, document text NOT NULL, phone text, email text, address text, city_department text, postal_code text, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(organization_id,document))`,
    );
    this.schemaReady = true;
  }

  async find(organizationId: string, document: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT id,full_name AS "fullName",document,phone,email,address,city_department AS "cityDepartment",postal_code AS "postalCode" FROM customers WHERE organization_id=$1 AND document=$2`,
      [organizationId, document],
    );
    return result.rows[0] ?? null;
  }

  async create(input: Record<string, unknown>) {
    const organizationId = String(input.organizationId ?? '');
    const document = String(input.document ?? '').trim();
    if (!organizationId || !document) throw new BadRequestException('La cédula es obligatoria');
    await this.prepare();
    const result = await this.pool.query(
      `INSERT INTO customers (id,organization_id,full_name,document,phone,email,address,city_department,postal_code) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (organization_id,document) DO UPDATE SET full_name=EXCLUDED.full_name,phone=EXCLUDED.phone,email=EXCLUDED.email,address=EXCLUDED.address,city_department=EXCLUDED.city_department,postal_code=EXCLUDED.postal_code RETURNING id,full_name AS "fullName",document,phone,email,address,city_department AS "cityDepartment",postal_code AS "postalCode"`,
      [randomUUID(), organizationId, input.fullName ?? null, document, input.phone ?? null, input.email ?? null, input.address ?? null, input.cityDepartment ?? null, input.postalCode ?? null],
    );
    return result.rows[0];
  }

  async list(organizationId: string, userId: string, roles: string[], page = 1, pageSize = 10) {
    await this.prepare();
    const platform = roles.some((role) => ['INGENIERIA', 'SUPER_ADMIN'].includes(role));
    if (!platform) {
      const membership = await this.pool.query(`SELECT 1 FROM memberships WHERE user_id=$1 AND organization_id=$2 AND status='ACTIVE'`, [userId, organizationId]);
      if (!membership.rowCount) throw new ForbiddenException('No tiene acceso a los clientes de esta organización');
    }
    const safePage = Math.max(1, Number(page) || 1);
    const safeSize = Math.min(100, Math.max(1, Number(pageSize) || 10));
    const offset = (safePage - 1) * safeSize;
    const [rows, total] = await Promise.all([
      this.pool.query(`SELECT id,full_name AS "fullName",document,phone,email,address,city_department AS "cityDepartment",postal_code AS "postalCode",created_at AS "createdAt" FROM customers WHERE organization_id=$1 ORDER BY full_name ASC NULLS LAST, document ASC LIMIT $2 OFFSET $3`, [organizationId, safeSize, offset]),
      this.pool.query(`SELECT COUNT(*)::int AS total FROM customers WHERE organization_id=$1`, [organizationId]),
    ]);
    return { rows: rows.rows, total: total.rows[0].total, page: safePage, pageSize: safeSize };
  }

  async update(id: string, organizationId: string, userId: string, roles: string[], input: Record<string, unknown>) {
    await this.prepare();
    const platform = roles.some((role) => ['INGENIERIA', 'SUPER_ADMIN'].includes(role));
    if (!platform) {
      const membership = await this.pool.query(`SELECT 1 FROM memberships WHERE user_id=$1 AND organization_id=$2 AND status='ACTIVE'`, [userId, organizationId]);
      if (!membership.rowCount) throw new ForbiddenException('No tiene acceso a los clientes de esta organización');
    }
    const result = await this.pool.query(
      `UPDATE customers SET phone=$3,email=$4,address=$5,city_department=$6,postal_code=$7 WHERE id=$1 AND organization_id=$2 RETURNING id,full_name AS "fullName",document,phone,email,address,city_department AS "cityDepartment",postal_code AS "postalCode",created_at AS "createdAt"`,
      [id, organizationId, input.phone ?? null, input.email ?? null, input.address ?? null, input.cityDepartment ?? null, input.postalCode ?? null],
    );
    if (!result.rowCount) throw new NotFoundException('Cliente no encontrado');
    return result.rows[0];
  }
}
