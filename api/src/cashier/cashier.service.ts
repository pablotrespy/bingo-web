import { BadRequestException, ForbiddenException, Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

@Injectable()
export class CashierService implements OnModuleInit {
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
    await this.pool.query(`CREATE TABLE IF NOT EXISTS sales_points (id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT, public_code char(6) UNIQUE NOT NULL, name text NULL, phone text NULL, email text NULL, address text NULL, postal_code text NULL, is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS cashier_shifts (id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT, local_id uuid NULL REFERENCES locals(id) ON DELETE RESTRICT, sales_point_id uuid NULL REFERENCES sales_points(id) ON DELETE RESTRICT, seller_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT, opened_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz NULL, status text NOT NULL DEFAULT 'ABIERTA', cards_sold integer NOT NULL DEFAULT 0, amount numeric(14,2) NOT NULL DEFAULT 0, notes text NULL, CHECK (status IN ('ABIERTA','CERRADA')))`);
    await this.pool.query(`ALTER TABLE cashier_shifts ALTER COLUMN local_id DROP NOT NULL`);
    await this.pool.query(`ALTER TABLE cashier_shifts ADD COLUMN IF NOT EXISTS sales_point_id uuid NULL REFERENCES sales_points(id) ON DELETE RESTRICT`);
    await this.pool.query(`CREATE INDEX IF NOT EXISTS cashier_shifts_sales_point_idx ON cashier_shifts(sales_point_id)`);
    await this.pool.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='cashier_shifts_context_check') THEN ALTER TABLE cashier_shifts ADD CONSTRAINT cashier_shifts_context_check CHECK (local_id IS NOT NULL OR sales_point_id IS NOT NULL); END IF; END $$`);
    await this.pool.query(`ALTER TABLE bingo_sales ADD COLUMN IF NOT EXISTS cashier_shift_id uuid NULL REFERENCES cashier_shifts(id) ON DELETE RESTRICT`);
    await this.pool.query(`CREATE INDEX IF NOT EXISTS bingo_sales_cashier_shift_idx ON bingo_sales(cashier_shift_id)`);
    this.schemaReady = true;
  }

  private async resolveSalesPoint(sellerUserId: string) {
    if (!sellerUserId) throw new BadRequestException('No se pudo identificar al vendedor');
    const result = await this.pool.query(`
      SELECT sp.id, sp.organization_id AS "organizationId", sp.name, sp.is_active AS "isActive"
      FROM users u
      INNER JOIN sales_points sp ON sp.id=u.sales_point_id
      WHERE u.id=$1
    `, [sellerUserId]);
    if (!result.rowCount) throw new BadRequestException('El usuario no tiene un punto de venta asignado');
    if (!result.rows[0].isActive) throw new BadRequestException('El punto de venta está inactivo');
    return result.rows[0];
  }

  private isAdmin(roles: string[] = []) {
    return roles.some((role) => ['ORG_ADMIN', 'OPERA_ADMIN', 'INGENIERIA', 'SUPER_ADMIN'].includes(role));
  }

  async open(localId: string, sellerUserId: string) {
    await this.prepare();
    if (!sellerUserId) throw new BadRequestException('No se pudo identificar al vendedor');
    const local = await this.pool.query('SELECT id,organization_id AS "organizationId" FROM locals WHERE id=$1 AND is_active=true', [localId]);
    if (!local.rowCount) throw new BadRequestException('Local no encontrado');
    const existing = await this.pool.query(`SELECT id FROM cashier_shifts WHERE local_id=$1 AND seller_user_id=$2 AND status='ABIERTA'`, [localId, sellerUserId]);
    if (existing.rowCount) return this.summary(existing.rows[0].id);
    const result = await this.pool.query(`INSERT INTO cashier_shifts (id,organization_id,local_id,seller_user_id) VALUES ($1,$2,$3,$4) RETURNING id`, [randomUUID(), local.rows[0].organizationId, localId, sellerUserId]);
    return this.summary(result.rows[0].id);
  }

  async openAtSalesPoint(sellerUserId: string) {
    await this.prepare();
    const point = await this.resolveSalesPoint(sellerUserId);
    const existing = await this.pool.query(`SELECT id FROM cashier_shifts WHERE sales_point_id=$1 AND status='ABIERTA' ORDER BY opened_at DESC LIMIT 1`, [point.id]);
    if (existing.rowCount) return this.summary(existing.rows[0].id);
    const result = await this.pool.query(`INSERT INTO cashier_shifts (id,organization_id,sales_point_id,seller_user_id) VALUES ($1,$2,$3,$4) RETURNING id`, [randomUUID(), point.organizationId, point.id, sellerUserId]);
    return this.summary(result.rows[0].id);
  }

  async current(localId: string, sellerUserId: string) {
    await this.prepare();
    const result = await this.pool.query(`SELECT id FROM cashier_shifts WHERE local_id=$1 AND seller_user_id=$2 AND status='ABIERTA' ORDER BY opened_at DESC LIMIT 1`, [localId, sellerUserId]);
    return result.rowCount ? this.summary(result.rows[0].id) : this.open(localId, sellerUserId);
  }

  async currentAtSalesPoint(sellerUserId: string, requestedSalesPointId?: string, roles: string[] = []) {
    await this.prepare();
    const admin = this.isAdmin(roles);
    const point = requestedSalesPointId && admin
      ? (await this.pool.query(`SELECT id, organization_id AS "organizationId", name, is_active AS "isActive" FROM sales_points WHERE id=$1`, [requestedSalesPointId])).rows[0]
      : await this.resolveSalesPoint(sellerUserId);
    if (!point) throw new ForbiddenException('Punto de venta no encontrado o sin acceso');
    const result = await this.pool.query(`SELECT id FROM cashier_shifts WHERE sales_point_id=$1 AND status='ABIERTA' ORDER BY opened_at DESC LIMIT 1`, [point.id]);
    return result.rowCount ? this.summary(result.rows[0].id) : null;
  }

  async summary(id: string, actor?: { sub?: string; roles?: string[] }) {
    await this.prepare();
    const result = await this.pool.query(`
      SELECT s.id, s.opened_at AS "openedAt", s.closed_at AS "closedAt", s.status,
             COALESCE(SUM(bs.quantity),0)::int AS "cardsSold",
             COALESCE(SUM(bs.quantity*g.card_value),0)::numeric AS amount,
             u.id AS "sellerId", u.public_code AS "sellerPublicCode",
             u.identification AS "sellerIdentification", u.full_name AS "sellerName",
             COALESCE(l.name, sp.name) AS "localName", sp.id AS "salesPointId", sp.name AS "salesPointName",
             o.name AS "organizationName",
             COALESCE(json_agg(json_build_object('saleId',bs.sale_code,'gameId',bs.game_id,'quantity',bs.quantity,'rangeStart',bs.range_start,'rangeEnd',bs.range_end,'amount',bs.quantity*g.card_value,'createdAt',bs.created_at) ORDER BY bs.created_at) FILTER (WHERE bs.id IS NOT NULL),'[]'::json) AS sales
      FROM cashier_shifts s
      JOIN users u ON u.id=s.seller_user_id
      JOIN organizations o ON o.id=s.organization_id
      LEFT JOIN locals l ON l.id=s.local_id
      LEFT JOIN sales_points sp ON sp.id=s.sales_point_id
      LEFT JOIN bingo_sales bs ON bs.cashier_shift_id=s.id
      LEFT JOIN bingo_games g ON g.id=bs.game_id
      WHERE s.id=$1
      GROUP BY s.id,u.id,l.id,sp.id,o.id
    `, [id]);
    if (!result.rowCount) throw new BadRequestException('Jornada de caja no encontrada');
    if (actor && !this.isAdmin(actor.roles)) {
      if (!actor.sub) throw new ForbiddenException('Sesión inválida');
      const access = await this.pool.query(`SELECT 1 FROM users u WHERE u.id=$1 AND (u.sales_point_id=$2 OR u.id=$3)`, [actor.sub, result.rows[0].salesPointId ?? null, result.rows[0].sellerId]);
      if (!access.rowCount) throw new ForbiddenException('No tiene acceso a esta jornada de caja');
    }
    return result.rows[0];
  }

  async detail(localId: string, from: string, to: string, identification?: string, actor?: { sub?: string; roles?: string[] }) {
    await this.prepare();
    if (!from || !to) throw new BadRequestException('Fecha inicial y fecha final son obligatorias');
    if (actor && !this.isAdmin(actor.roles)) {
      if (!actor.sub) throw new ForbiddenException('Sesión inválida');
      const access = await this.pool.query(`SELECT 1 FROM users u LEFT JOIN memberships m ON m.user_id=u.id AND m.status='ACTIVE' INNER JOIN locals l ON l.id=$2 WHERE u.id=$1 AND (u.sales_point_id IS NULL OR m.organization_id=l.organization_id)`, [actor.sub, localId]);
      if (!access.rowCount) throw new ForbiddenException('No tiene acceso a este local');
    }
    const seller = identification?.trim();
    const result = await this.pool.query(`
      SELECT bs.sale_code AS "saleId", bs.customer_document AS "buyerDocument", bs.sale_mode AS "saleMode",
             g.public_code AS "gamePublicCode", g.name AS "gameName", g.bingo_at AS "bingoAt", bs.quantity,
             bs.range_start AS "rangeStart", bs.range_end AS "rangeEnd",
             (bs.quantity*g.card_value)::numeric AS amount, bs.created_at AS "createdAt",
             u.full_name AS "sellerName", u.identification AS identification,
             u.public_code AS "sellerPublicCode", COALESCE(l.name,sp.name) AS "localName",
             sp.name AS "salesPointName"
      FROM bingo_sales bs
      JOIN bingo_games g ON g.id=bs.game_id
      JOIN cashier_shifts s ON s.id=bs.cashier_shift_id
      JOIN users u ON u.id=s.seller_user_id
      LEFT JOIN locals l ON l.id=s.local_id
      LEFT JOIN sales_points sp ON sp.id=s.sales_point_id
      WHERE s.local_id=$1
        AND (bs.created_at AT TIME ZONE 'America/Bogota')::date >= $2::date
        AND (bs.created_at AT TIME ZONE 'America/Bogota')::date <= $3::date
        AND ($4::text IS NULL OR u.identification=$4 OR u.public_code=$4 OR u.id::text=$4)
      ORDER BY bs.created_at ASC
    `, [localId, from, to, seller || null]);
    const total = result.rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const sellers = [...new Set(result.rows.map((row) => row.sellerName).filter(Boolean))];
    return { from, to, identification: seller ?? '', sellerName: sellers.length === 1 ? sellers[0] : null, localName: result.rows[0]?.localName ?? null, sales: result.rows, total };
  }
  async ticket(saleCode: string, actor: { sub?: string; roles?: string[] }) {
    await this.prepare();
    const sale = await this.pool.query(`SELECT bs.sale_code AS "saleId",bs.customer_document AS "document",bs.quantity,bs.range_start AS "rangeStart",bs.range_end AS "rangeEnd",bs.sale_mode AS "saleMode",bs.created_at AS "createdAt",g.id AS "gameId",g.public_code AS "gamePublicCode",g.name AS "gameName",g.card_value AS "cardValue",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.bingo_at AS "bingoAt",s.sales_point_id AS "salesPointId",s.organization_id AS "organizationId" FROM bingo_sales bs JOIN bingo_games g ON g.id=bs.game_id JOIN cashier_shifts s ON s.id=bs.cashier_shift_id WHERE bs.sale_code=$1`, [saleCode]);
    if (!sale.rowCount) throw new BadRequestException('Venta no encontrada');
    const row = sale.rows[0];
    if (!this.isAdmin(actor.roles)) {
      if (!actor.sub) throw new ForbiddenException('Sesión inválida');
      const access = await this.pool.query(`SELECT 1 FROM users u WHERE u.id=$1 AND u.sales_point_id=$2`, [actor.sub, row.salesPointId]);
      if (!access.rowCount) throw new ForbiddenException('No tiene acceso a esta tirilla');
    }
    const limit = row.saleMode === 'serie' ? 6 : Math.min(5, Number(row.quantity));
    const cards = await this.pool.query(`SELECT card_number AS "cardNumber",series_number AS "seriesNumber",grid FROM bingo_card_catalog WHERE card_number BETWEEN $1 AND $2 ORDER BY card_number ASC LIMIT $3`, [row.rangeStart, row.rangeEnd, limit]);
    return { ...row, cards: cards.rows };
  }

  async detailBySalesPoint(salesPointId: string, from: string, to: string, identification: string | undefined, actor: { sub?: string; roles?: string[] }) {
    await this.prepare();
    if (!from || !to) throw new BadRequestException('Fecha inicial y fecha final son obligatorias');
    if (!actor.sub) throw new ForbiddenException('Sesión inválida');
    if (!this.isAdmin(actor.roles)) {
      const own = await this.pool.query(`SELECT sales_point_id AS "salesPointId" FROM users WHERE id=$1`, [actor.sub]);
      if (own.rows[0]?.salesPointId !== salesPointId) throw new ForbiddenException('Solo puede consultar las ventas de su punto de venta');
    }
    const seller = identification?.trim();
    const result = await this.pool.query(`
      SELECT bs.sale_code AS "saleId", bs.customer_document AS "buyerDocument", bs.sale_mode AS "saleMode",
             g.public_code AS "gamePublicCode", g.name AS "gameName", g.bingo_at AS "bingoAt", bs.quantity,
             bs.range_start AS "rangeStart", bs.range_end AS "rangeEnd",
             (bs.quantity*g.card_value)::numeric AS amount, bs.created_at AS "createdAt",
             u.full_name AS "sellerName", u.identification AS identification,
             u.public_code AS "sellerPublicCode", sp.name AS "localName",
             sp.name AS "salesPointName"
      FROM bingo_sales bs
      JOIN bingo_games g ON g.id=bs.game_id
      JOIN cashier_shifts s ON s.id=bs.cashier_shift_id
      JOIN users u ON u.id=s.seller_user_id
      JOIN sales_points sp ON sp.id=s.sales_point_id
      WHERE s.sales_point_id=$1
        AND (bs.created_at AT TIME ZONE 'America/Bogota')::date >= $2::date
        AND (bs.created_at AT TIME ZONE 'America/Bogota')::date <= $3::date
        AND ($4::text IS NULL OR u.identification=$4 OR u.public_code=$4 OR u.id::text=$4)
      ORDER BY bs.created_at ASC
    `, [salesPointId, from, to, seller || null]);
    const total = result.rows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
    const sellers = [...new Set(result.rows.map((row) => row.sellerName).filter(Boolean))];
    return { from, to, identification: seller ?? '', sellerName: sellers.length === 1 ? sellers[0] : null, localName: result.rows[0]?.localName ?? null, salesPointName: result.rows[0]?.salesPointName ?? null, sales: result.rows, total };
  }

  async close(id: string, sellerUserId: string, notes?: string) {
    await this.prepare();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const shift = await client.query(`SELECT id FROM cashier_shifts WHERE id=$1 AND seller_user_id=$2 AND status='ABIERTA' FOR UPDATE`, [id, sellerUserId]);
      if (!shift.rowCount) throw new BadRequestException('La jornada no existe, ya fue cerrada o no pertenece al vendedor');
      await client.query(`UPDATE cashier_shifts s SET closed_at=now(),status='CERRADA',cards_sold=COALESCE(x.cards_sold,0),amount=COALESCE(x.amount,0),notes=$2 FROM (SELECT COALESCE(SUM(quantity),0)::int AS cards_sold,COALESCE(SUM(bs.quantity*g.card_value),0)::numeric AS amount FROM bingo_sales bs JOIN bingo_games g ON g.id=bs.game_id WHERE bs.cashier_shift_id=$1) x WHERE s.id=$1`, [id, notes ?? null]);
      await client.query('COMMIT');
      return this.summary(id);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}




