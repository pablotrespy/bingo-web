import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

@Injectable()
export class SalesPointsService implements OnModuleInit {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}
  private schemaReady = false;

  async onModuleInit() {
    await this.prepare();
  }

  private async prepare() {
    if (this.schemaReady) return;
    await this.pool.query(`CREATE SEQUENCE IF NOT EXISTS sales_point_public_code_seq START 1`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS sales_points (id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT, public_code char(6) UNIQUE NOT NULL, name text NULL, phone text NULL, email text NULL, address text NULL, postal_code text NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS rooms (id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT, local_id uuid NULL REFERENCES locals(id) ON DELETE RESTRICT, public_code char(6) UNIQUE NOT NULL, name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`);
    await this.pool.query(`ALTER TABLE rooms ALTER COLUMN local_id DROP NOT NULL`);
    await this.pool.query(`ALTER TABLE sales_points ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS sales_point_rooms (sales_point_id uuid NOT NULL REFERENCES sales_points(id) ON DELETE CASCADE, room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (sales_point_id, room_id))`);
    this.schemaReady = true;
  }
  async list(organizationId: string, actor?: { sub?: string; roles?: string[] }) {
    await this.prepare();
    if (actor && !actor.roles?.some((role) => ['INGENIERIA', 'SUPER_ADMIN'].includes(role))) {
      const access = await this.pool.query(`SELECT 1 FROM memberships WHERE user_id=$1 AND organization_id=$2 AND status='ACTIVE'`, [actor.sub, organizationId]);
      if (!access.rowCount) throw new ForbiddenException('No tiene acceso a esta organización');
    }
    const result = await this.pool.query(`SELECT id, public_code AS "publicCode", organization_id AS "organizationId", name, phone, email, address, postal_code AS "postalCode", is_active AS "isActive", created_at AS "createdAt" FROM sales_points WHERE organization_id=$1 ORDER BY public_code ASC`, [organizationId]);
    return result.rows;
  }
  async create(input: { organizationId?: string; name?: string; phone?: string; email?: string; address?: string; postalCode?: string }) {
    if (!input.organizationId) throw new BadRequestException('La organización es obligatoria');
    await this.prepare();
    const organization = await this.pool.query(`SELECT id FROM organizations WHERE id=$1`, [input.organizationId]);
    if (!organization.rowCount) throw new BadRequestException('Organización no encontrada');
    const id = randomUUID();
    const result = await this.pool.query(`INSERT INTO sales_points (id, organization_id, public_code, name, phone, email, address, postal_code) VALUES ($1,$2,lpad(nextval('sales_point_public_code_seq')::text,6,'0'),$3,$4,$5,$6,$7) RETURNING id, public_code AS "publicCode", organization_id AS "organizationId", name, phone, email, address, postal_code AS "postalCode", is_active AS "isActive"`, [id, input.organizationId, input.name?.trim() || null, input.phone?.trim() || null, input.email?.trim() || null, input.address?.trim() || null, input.postalCode?.trim() || null]);
    return result.rows[0];
  }
  private isUuid(value: string) {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value ?? '');
  }
  private async findPoint(salesPointId: string) {
    if (!this.isUuid(salesPointId)) throw new BadRequestException('Punto de venta inválido');
    const result = await this.pool.query(`SELECT id, organization_id AS "organizationId" FROM sales_points WHERE id=$1`, [salesPointId]);
    if (!result.rowCount) throw new NotFoundException('Punto de venta no encontrado');
    return result.rows[0];
  }
  async listRooms(salesPointId: string, actor?: { sub?: string; roles?: string[] }) {
    await this.prepare();
    const point = await this.findPoint(salesPointId);
    if (actor && !actor.roles?.some((role) => ['INGENIERIA', 'SUPER_ADMIN'].includes(role))) {
      const access = await this.pool.query(`SELECT 1 FROM memberships WHERE user_id=$1 AND organization_id=$2 AND status='ACTIVE'`, [actor.sub, point.organizationId]);
      if (!access.rowCount) throw new ForbiddenException('No tiene acceso a este punto de venta');
    }
    const result = await this.pool.query(`SELECT r.id, r.public_code AS "publicCode", r.name, r.organization_id AS "organizationId", r.local_id AS "localId" FROM sales_point_rooms spr INNER JOIN rooms r ON r.id=spr.room_id WHERE spr.sales_point_id=$1 ORDER BY r.public_code ASC`, [salesPointId]);
    return result.rows;
  }
  async assignRoom(salesPointId: string, roomId: string) {
    await this.prepare();
    const point = await this.findPoint(salesPointId);
    if (!this.isUuid(roomId)) throw new BadRequestException('Sala inválida');
    const room = await this.pool.query(`SELECT id, organization_id AS "organizationId" FROM rooms WHERE id=$1`, [roomId]);
    if (!room.rowCount) throw new NotFoundException('Sala no encontrada');
    if (room.rows[0].organizationId !== point.organizationId) throw new BadRequestException('La sala no pertenece a la organización del punto de venta');
    await this.pool.query(`INSERT INTO sales_point_rooms (sales_point_id, room_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [salesPointId, roomId]);
    return this.listRooms(salesPointId);
  }
  async unassignRoom(salesPointId: string, roomId: string) {
    await this.prepare();
    await this.findPoint(salesPointId);
    if (!this.isUuid(roomId)) throw new BadRequestException('Sala inválida');
    await this.pool.query(`DELETE FROM sales_point_rooms WHERE sales_point_id=$1 AND room_id=$2`, [salesPointId, roomId]);
    return this.listRooms(salesPointId);
  }
  async update(salesPointId: string, input: { name?: string; phone?: string; email?: string; address?: string; postalCode?: string; isActive?: boolean }) {
    await this.prepare();
    await this.findPoint(salesPointId);
    if (input.isActive !== undefined && typeof input.isActive !== 'boolean') throw new BadRequestException('Estado inválido');
    const result = await this.pool.query(`
      UPDATE sales_points
      SET name=COALESCE($2,name), phone=COALESCE($3,phone), email=COALESCE($4,email),
          address=COALESCE($5,address), postal_code=COALESCE($6,postal_code),
          is_active=COALESCE($7,is_active), updated_at=now()
      WHERE id=$1
      RETURNING id, public_code AS "publicCode", organization_id AS "organizationId", name, phone, email, address, postal_code AS "postalCode", is_active AS "isActive"
    `, [salesPointId, input.name?.trim() || null, input.phone?.trim() || null, input.email?.trim() || null, input.address?.trim() || null, input.postalCode?.trim() || null, input.isActive ?? null]);
    return result.rows[0];
  }
}
