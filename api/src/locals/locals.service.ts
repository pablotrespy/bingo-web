import { BadRequestException, Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

@Injectable()
export class LocalsService implements OnModuleInit {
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
    await this.pool.query(`ALTER TABLE locals ADD COLUMN IF NOT EXISTS address TEXT`);
    await this.pool.query(`ALTER TABLE locals ADD COLUMN IF NOT EXISTS postal_code VARCHAR(20)`);
    await this.pool.query(`ALTER TABLE locals ADD COLUMN IF NOT EXISTS phone VARCHAR(40)`);
    await this.pool.query(`ALTER TABLE locals ADD COLUMN IF NOT EXISTS email VARCHAR(160)`);
    await this.pool.query(`ALTER TABLE locals ADD COLUMN IF NOT EXISTS public_code CHAR(6)`);
    await this.pool.query(`CREATE SEQUENCE IF NOT EXISTS local_public_code_seq START 1`);
    await this.pool.query(`UPDATE locals SET public_code=lpad(nextval('local_public_code_seq')::text,6,'0') WHERE public_code IS NULL`);
    this.schemaReady = true;
  }

  async list(organizationId: string) {
    await this.prepare();
    const result = await this.pool.query(`SELECT id, public_code AS "publicCode", organization_id AS "organizationId", name, code, address, postal_code AS "postalCode", phone, email, is_active AS "isActive" FROM locals WHERE organization_id=$1 ORDER BY public_code ASC`, [organizationId]);
    return result.rows;
  }

  async create(input: { organizationId?: string; name?: string; address?: string; postalCode?: string; phone?: string; email?: string; isActive?: boolean }) {
    if (!input.organizationId || !input.name?.trim()) throw new BadRequestException('Organización y nombre del local son obligatorios');
    await this.prepare();
    const id = randomUUID();
    const result = await this.pool.query(`INSERT INTO locals (id, organization_id, name, code, public_code, address, postal_code, phone, email, is_active, created_at, updated_at) VALUES ($1,$2,$3,lpad(nextval('local_public_code_seq')::text,6,'0'),lpad(currval('local_public_code_seq')::text,6,'0'),$4,$5,$6,$7,$8,now(),now()) RETURNING id, public_code AS "publicCode", organization_id AS "organizationId", name, code, address, postal_code AS "postalCode", phone, email, is_active AS "isActive"`, [id, input.organizationId, input.name.trim(), input.address?.trim() || null, input.postalCode?.trim() || null, input.phone?.trim() || null, input.email?.trim() || null, input.isActive !== false]);
    return result.rows[0];
  }

  async updateStatus(id: string, isActive: boolean) {
    await this.prepare();
    const result = await this.pool.query(`UPDATE locals SET is_active=$2, updated_at=now() WHERE id=$1 RETURNING id, is_active AS "isActive"`, [id, isActive]);
    if (!result.rowCount) throw new BadRequestException('Local no encontrado');
    return result.rows[0];
  }
}
