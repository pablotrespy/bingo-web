import { BadRequestException, ForbiddenException, Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool, PoolClient } from 'pg';
import { PG_POOL } from '../db/db.module';

@Injectable()
export class GamesService implements OnModuleInit {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}
  private schemaReady = false;
  private schemaPromise: Promise<void> | null = null;

  async onModuleInit() {
    await this.prepare();
  }

  async prepare() {
    if (this.schemaReady) return;
    if (this.schemaPromise) return this.schemaPromise;
    this.schemaPromise = this.prepareInternal().finally(() => {
      this.schemaPromise = null;
    });
    return this.schemaPromise;
  }

  private async prepareInternal() {
    if (this.schemaReady) return;
    await this.pool.query(
      `CREATE SEQUENCE IF NOT EXISTS bingo_game_code_seq START 1`,
    );
    await this.pool.query(
      `CREATE SEQUENCE IF NOT EXISTS sale_transaction_seq START 1`,
    );
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS bingo_games (id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT, room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT, public_code char(6) UNIQUE NOT NULL, name text NOT NULL, bingo_type text NOT NULL, card_value numeric(12,2) NOT NULL, total_prize numeric(12,2) NOT NULL, line_prize numeric(12,2) NOT NULL, bingo_prize numeric(12,2) NOT NULL, line_percent numeric(5,2) NOT NULL DEFAULT 30, bingo_percent numeric(5,2) NOT NULL DEFAULT 70, sale_open_at timestamptz NOT NULL, sale_close_at timestamptz NOT NULL, bingo_at timestamptz NOT NULL, cards_sold integer NOT NULL DEFAULT 0, started_at timestamptz NULL, status text NOT NULL DEFAULT 'PROGRAMADO', created_at timestamptz NOT NULL DEFAULT now())`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_games ADD COLUMN IF NOT EXISTS line_percent numeric(5,2) NOT NULL DEFAULT 30`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_games ADD COLUMN IF NOT EXISTS bingo_percent numeric(5,2) NOT NULL DEFAULT 70`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_games ADD COLUMN IF NOT EXISTS cards_sold integer NOT NULL DEFAULT 0`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_games ADD COLUMN IF NOT EXISTS started_at timestamptz NULL`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_games ADD COLUMN IF NOT EXISTS canceled boolean NOT NULL DEFAULT false`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_games ADD COLUMN IF NOT EXISTS sale_modes jsonb NOT NULL DEFAULT '{"carton":true,"mediaSerie":false,"serie":false}'::jsonb`,
    );
    await this.pool.query(`CREATE EXTENSION IF NOT EXISTS pgcrypto`);
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS bingo_card_catalog (card_number integer PRIMARY KEY, series_number integer NOT NULL, grid jsonb NOT NULL)`,
    );
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS bingo_draws (game_id uuid PRIMARY KEY REFERENCES bingo_games(id) ON DELETE CASCADE, started boolean NOT NULL DEFAULT false, finished boolean NOT NULL DEFAULT false, current integer NULL, called_numbers jsonb NOT NULL DEFAULT '[]'::jsonb, updated_at timestamptz NOT NULL DEFAULT now())`,
    );
    await this.pool.query(`ALTER TABLE bingo_draws ADD COLUMN IF NOT EXISTS line_bp integer NULL`);
    await this.pool.query(`ALTER TABLE bingo_draws ADD COLUMN IF NOT EXISTS line_bc integer NULL`);
    await this.pool.query(`ALTER TABLE bingo_draws ADD COLUMN IF NOT EXISTS bingo_bp integer NULL`);
    await this.pool.query(`ALTER TABLE bingo_draws ADD COLUMN IF NOT EXISTS bingo_bc integer NULL`);
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS bingo_cards (id uuid PRIMARY KEY, game_id uuid NOT NULL REFERENCES bingo_games(id) ON DELETE CASCADE, series_number integer NOT NULL, card_number integer NOT NULL, grid jsonb NOT NULL, sold boolean NOT NULL DEFAULT false, UNIQUE(game_id,card_number))`,
    );
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS bingo_sales (id uuid PRIMARY KEY, sale_code varchar(7) UNIQUE NOT NULL, game_id uuid NOT NULL REFERENCES bingo_games(id), customer_document text, quantity integer NOT NULL, range_start integer NOT NULL, range_end integer NOT NULL, sale_mode text NULL, created_at timestamptz NOT NULL DEFAULT now())`,
    );
    await this.pool.query(
      `CREATE INDEX IF NOT EXISTS bingo_sales_game_range_idx ON bingo_sales(game_id, range_start, range_end)`,
    );
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS sales_points (id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT, public_code char(6) UNIQUE NOT NULL, name text NULL, phone text NULL, email text NULL, address text NULL, postal_code text NULL, is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`,
    );
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS sales_point_rooms (sales_point_id uuid NOT NULL REFERENCES sales_points(id) ON DELETE CASCADE, room_id uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (sales_point_id, room_id))`,
    );
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS cashier_shifts (id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT, local_id uuid NULL REFERENCES locals(id) ON DELETE RESTRICT, sales_point_id uuid NULL REFERENCES sales_points(id) ON DELETE RESTRICT, seller_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT, opened_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz NULL, status text NOT NULL DEFAULT 'ABIERTA', cards_sold integer NOT NULL DEFAULT 0, amount numeric(14,2) NOT NULL DEFAULT 0, notes text NULL, CHECK (status IN ('ABIERTA','CERRADA')))`,
    );
    await this.pool.query(
      `ALTER TABLE cashier_shifts ALTER COLUMN local_id DROP NOT NULL`,
    );
    await this.pool.query(
      `ALTER TABLE cashier_shifts ADD COLUMN IF NOT EXISTS sales_point_id uuid NULL REFERENCES sales_points(id) ON DELETE RESTRICT`,
    );
    await this.pool.query(`CREATE TABLE IF NOT EXISTS cashier_shifts (id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT, local_id uuid NOT NULL REFERENCES locals(id) ON DELETE RESTRICT, seller_user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT, opened_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz NULL, status text NOT NULL DEFAULT 'ABIERTA', cards_sold integer NOT NULL DEFAULT 0, amount numeric(14,2) NOT NULL DEFAULT 0, notes text NULL, CHECK (status IN ('ABIERTA','CERRADA')))`);
    await this.pool.query(`ALTER TABLE bingo_sales ADD COLUMN IF NOT EXISTS cashier_shift_id uuid NULL REFERENCES cashier_shifts(id) ON DELETE RESTRICT`);
    await this.pool.query(`ALTER TABLE bingo_sales ADD COLUMN IF NOT EXISTS sale_mode text NULL`);
    await this.pool.query(`CREATE INDEX IF NOT EXISTS bingo_sales_cashier_shift_idx ON bingo_sales(cashier_shift_id)`);
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS bingo_winners (id uuid PRIMARY KEY, game_id uuid NOT NULL REFERENCES bingo_games(id) ON DELETE CASCADE, organization_id uuid NOT NULL, room_id uuid NULL, room_name text NULL, game_public_code char(6) NULL, game_name text NULL, game_bingo_at timestamptz NULL, prize_type text NOT NULL CHECK (prize_type IN ('line','bingo')), card_number integer NOT NULL, series_number integer NULL, bp integer NULL, bc integer NULL, called_numbers jsonb NOT NULL DEFAULT '[]'::jsonb, sale_id uuid NULL REFERENCES bingo_sales(id) ON DELETE SET NULL, sale_code varchar(7) NULL, quantity integer NULL, range_start integer NULL, range_end integer NULL, customer_id uuid NULL, customer_document text NULL, customer_name text NULL, customer_phone text NULL, customer_email text NULL, sales_point_id uuid NULL, sales_point_name text NULL, seller_user_id uuid NULL, seller_name text NULL, seller_identification text NULL, won_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(game_id, prize_type, card_number))`,
    );
    await this.pool.query(
      `CREATE INDEX IF NOT EXISTS bingo_winners_game_idx ON bingo_winners(game_id)`,
    );
    await this.pool.query(
      `CREATE INDEX IF NOT EXISTS bingo_winners_document_idx ON bingo_winners(organization_id, customer_document)`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_winners ADD COLUMN IF NOT EXISTS prize_total numeric(14,2) NULL`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_winners ADD COLUMN IF NOT EXISTS winners_count integer NULL`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_winners ADD COLUMN IF NOT EXISTS prize_share numeric(14,2) NULL`,
    );
    await this.pool.query(`ALTER TABLE bingo_winners ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'POR PAGAR'`);
    await this.pool.query(`ALTER TABLE bingo_winners ADD COLUMN IF NOT EXISTS paid_at timestamptz NULL`);
    await this.pool.query(`ALTER TABLE bingo_winners ADD COLUMN IF NOT EXISTS paid_by_user_id uuid NULL`);
    // Motor automático de jugadas (Etapa 2). `loaded_at` marca la jugada que
    // está al aire en la sala; `archived_at` la saca del aire al terminar.
    await this.pool.query(
      `ALTER TABLE bingo_games ADD COLUMN IF NOT EXISTS driver text NULL`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_games ADD COLUMN IF NOT EXISTS phase text NULL`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_games ADD COLUMN IF NOT EXISTS loaded_at timestamptz NULL`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_games ADD COLUMN IF NOT EXISTS archived_at timestamptz NULL`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_games ADD COLUMN IF NOT EXISTS cancel_reason text NULL`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_draws ADD COLUMN IF NOT EXISTS called_at timestamptz NULL`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_draws ADD COLUMN IF NOT EXISTS bingo_detected_at timestamptz NULL`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_draws ADD COLUMN IF NOT EXISTS finish_at timestamptz NULL`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_draws ADD COLUMN IF NOT EXISTS archive_at timestamptz NULL`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_draws ADD COLUMN IF NOT EXISTS cut boolean NOT NULL DEFAULT false`,
    );
    await this.pool.query(
      `ALTER TABLE bingo_draws ADD COLUMN IF NOT EXISTS cut_reason text NULL`,
    );
    await this.pool.query(
      `CREATE TABLE IF NOT EXISTS draw_engine_events (id uuid PRIMARY KEY, game_id uuid NULL, room_id uuid NULL, event text NOT NULL, details jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now())`,
    );
    await this.pool.query(
      `CREATE INDEX IF NOT EXISTS draw_engine_events_game_idx ON draw_engine_events(game_id, created_at)`,
    );
    this.schemaReady = true;
  }
  private readonly statusSql = `CASE WHEN g.canceled THEN 'CANCELADO' WHEN g.archived_at IS NOT NULL AND COALESCE(d.cut,false) THEN 'CORTADA' WHEN COALESCE(d.finished,false) THEN 'FINALIZADA' WHEN g.archived_at IS NOT NULL THEN 'FINALIZADA' WHEN g.started_at IS NOT NULL OR COALESCE(d.started,false) OR COALESCE(d.current,0) > 0 OR COALESCE(jsonb_array_length(d.called_numbers),0) > 0 THEN 'EN JUEGO' WHEN g.loaded_at IS NOT NULL THEN 'ESPERA' WHEN g.cards_sold = 0 AND now() >= g.sale_close_at THEN 'CANCELADO' WHEN now() < g.sale_open_at THEN 'PROGRAMADO' WHEN now() < g.sale_close_at THEN 'VENTA' ELSE 'VENTA CERRADA' END`;
  async create(input: Record<string, unknown>) {
    const organizationId = String(input.organizationId ?? '');
    const roomId = String(input.roomId ?? '');
    const name = String(input.name ?? '').trim();
    if (!organizationId || !roomId || !name)
      throw new BadRequestException(
        'Organización, sala y nombre son obligatorios',
      );
    await this.prepare();
    const room = await this.pool.query(
      `SELECT id,local_id AS "localId",auto_start AS "autoStart",draw_interval_minutes AS "drawIntervalMinutes",load_lead_minutes AS "loadLeadMinutes",min_schedule_lead_minutes AS "minScheduleLeadMinutes" FROM rooms WHERE id=$1 AND organization_id=$2`,
      [roomId, organizationId],
    );
    if (!room.rowCount)
      throw new BadRequestException('La sala no pertenece a la organización');
    const values = [
      randomUUID(),
      organizationId,
      roomId,
      name,
      input.bingoType,
      input.cardValue,
      input.totalPrize,
      input.linePrize,
      input.bingoPrize,
      input.linePercent ?? 30,
      input.bingoPercent ?? 70,
      JSON.stringify(input.saleModes ?? { carton: true, mediaSerie: false, serie: false }),
      input.saleOpenAt,
      input.saleCloseAt,
      input.bingoAt,
    ];
    if (values.slice(4).some((value) => value === undefined || value === ''))
      throw new BadRequestException(
        'Todos los campos del bingo son obligatorios',
      );
    const saleOpenAt = new Date(String(input.saleOpenAt));
    const saleCloseAt = new Date(String(input.saleCloseAt));
    const bingoAt = new Date(String(input.bingoAt));
    if (
      Number.isNaN(saleOpenAt.getTime()) ||
      Number.isNaN(saleCloseAt.getTime()) ||
      Number.isNaN(bingoAt.getTime()) ||
      !(saleOpenAt < saleCloseAt && saleCloseAt < bingoAt)
    )
      throw new BadRequestException(
        'Los horarios deben cumplir: apertura < cierre de venta < hora de la jugada',
      );
    const roomConfig = room.rows[0];
    const loadLead = Number(roomConfig.loadLeadMinutes ?? 2);
    const minLead = roomConfig.autoStart
      ? Number(roomConfig.minScheduleLeadMinutes ?? 0)
      : 0;
    const slot = Number(roomConfig.drawIntervalMinutes ?? 0);
    if (minLead > 0 && bingoAt.getTime() < Date.now() + minLead * 60 * 1000)
      throw new BadRequestException(
        `La jugada debe programarse con al menos ${minLead} minutos de anticipación`,
      );
    if (saleCloseAt.getTime() > bingoAt.getTime() - loadLead * 60 * 1000)
      throw new BadRequestException(
        `El cierre de venta debe ser al menos ${loadLead} minutos antes de la hora de la jugada`,
      );
    if (slot > 0) {
      const conflict = await this.pool.query(
        `SELECT id,public_code AS "publicCode",bingo_at AS "bingoAt" FROM bingo_games WHERE room_id=$1 AND canceled=false AND archived_at IS NULL AND bingo_at > $2::timestamptz - ($3 * interval '1 minute') AND bingo_at < $2::timestamptz + ($3 * interval '1 minute') LIMIT 1`,
        [roomId, bingoAt.toISOString(), slot],
      );
      if (conflict.rowCount)
        throw new BadRequestException(
          `Ya hay una jugada en esta sala dentro de la franja de ${slot} minutos`,
        );
    }
    const result = await this.pool.query(
      `INSERT INTO bingo_games (id,organization_id,room_id,public_code,name,bingo_type,card_value,total_prize,line_prize,bingo_prize,line_percent,bingo_percent,sale_modes,sale_open_at,sale_close_at,bingo_at) VALUES ($1,$2,$3,lpad(nextval('bingo_game_code_seq')::text,6,'0'),$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id,public_code AS "publicCode",name,bingo_type AS "bingoType",card_value AS "cardValue",total_prize AS "totalPrize",line_prize AS "linePrize",bingo_prize AS "bingoPrize",line_percent AS "linePercent",bingo_percent AS "bingoPercent",sale_modes AS "saleModes",sale_open_at AS "saleOpenAt",sale_close_at AS "saleCloseAt",bingo_at AS "bingoAt",status,room_id AS "roomId"`,
      values,
    );
    return { ...result.rows[0], localId: room.rows[0].localId };
  }
  async listOrganization(id: string, options?: { limit?: number; status?: string; from?: string; to?: string }) {
    await this.prepare();
    const limit = Math.min(500, Math.max(1, Number(options?.limit ?? 200) || 200));
    const status = String(options?.status ?? '').trim().toUpperCase();
    const from = String(options?.from ?? '').trim();
    const to = String(options?.to ?? '').trim();
    const params: unknown[] = [id];
    const filters: string[] = ['g.organization_id=$1'];
    if (from) { params.push(from); filters.push(`(g.bingo_at AT TIME ZONE 'America/Bogota')::date >= $${params.length}::date`); }
    if (to) { params.push(to); filters.push(`(g.bingo_at AT TIME ZONE 'America/Bogota')::date <= $${params.length}::date`); }
    if (status) { params.push(status); filters.push(`(${this.statusSql}) = $${params.length}`); }
    params.push(limit);
    const result = await this.pool.query(
      `SELECT g.id,g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.cards_sold AS "cardsSold",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.sale_modes AS "saleModes",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.bingo_at AS "bingoAt",g.loaded_at AS "loadedAt",g.archived_at AS "archivedAt",g.driver,g.phase,g.started_at AS "startedAt",g.cancel_reason AS "cancelReason",${this.statusSql} AS status,g.room_id AS "roomId",r.name AS "roomName",r.local_id AS "localId" FROM bingo_games g LEFT JOIN bingo_draws d ON d.game_id=g.id JOIN rooms r ON r.id=g.room_id WHERE ${filters.join(' AND ')} ORDER BY g.bingo_at DESC, g.public_code DESC LIMIT $${params.length}`,
      params,
    );
    return result.rows;
  }
  async listLocal(id: string, options?: { limit?: number; status?: string; from?: string; to?: string }) {
    await this.prepare();
    const limit = Math.min(500, Math.max(1, Number(options?.limit ?? 200) || 200));
    const status = String(options?.status ?? '').trim().toUpperCase();
    const from = String(options?.from ?? '').trim();
    const to = String(options?.to ?? '').trim();
    const params: unknown[] = [id];
    const filters: string[] = ['r.local_id=$1'];
    if (from) { params.push(from); filters.push(`(g.bingo_at AT TIME ZONE 'America/Bogota')::date >= $${params.length}::date`); }
    if (to) { params.push(to); filters.push(`(g.bingo_at AT TIME ZONE 'America/Bogota')::date <= $${params.length}::date`); }
    if (status) { params.push(status); filters.push(`(${this.statusSql}) = $${params.length}`); }
    params.push(limit);
    const result = await this.pool.query(
      `SELECT g.id,g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.cards_sold AS "cardsSold",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.sale_modes AS "saleModes",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.bingo_at AS "bingoAt",g.loaded_at AS "loadedAt",g.archived_at AS "archivedAt",g.driver,g.phase,g.started_at AS "startedAt",g.cancel_reason AS "cancelReason",${this.statusSql} AS status,g.room_id AS "roomId",r.public_code AS "roomPublicCode",r.name AS "roomName",r.local_id AS "localId" FROM bingo_games g LEFT JOIN bingo_draws d ON d.game_id=g.id JOIN rooms r ON r.id=g.room_id WHERE ${filters.join(' AND ')} ORDER BY g.bingo_at DESC, g.public_code DESC LIMIT $${params.length}`,
      params,
    );
    return result.rows;
  }
  async listSalesPoint(salesPointId: string, options?: { limit?: number; status?: string; from?: string; to?: string }) {
    await this.prepare();
    const point = await this.pool.query(`SELECT id, organization_id AS "organizationId", is_active AS "isActive" FROM sales_points WHERE id=$1`, [salesPointId]);
    if (!point.rowCount) throw new BadRequestException('Punto de venta no encontrado');
    if (!point.rows[0].isActive) throw new BadRequestException('El punto de venta está inactivo');
    const limit = Math.min(500, Math.max(1, Number(options?.limit ?? 200) || 200));
    const status = String(options?.status ?? '').trim().toUpperCase();
    const from = String(options?.from ?? '').trim();
    const to = String(options?.to ?? '').trim();
    const params: unknown[] = [salesPointId, point.rows[0].organizationId];
    const filters: string[] = ['spr.sales_point_id=$1', 'r.organization_id=$2'];
    if (from) { params.push(from); filters.push(`(g.bingo_at AT TIME ZONE 'America/Bogota')::date >= $${params.length}::date`); }
    if (to) { params.push(to); filters.push(`(g.bingo_at AT TIME ZONE 'America/Bogota')::date <= $${params.length}::date`); }
    if (status) { params.push(status); filters.push(`(${this.statusSql}) = $${params.length}`); }
    params.push(limit);
    const result = await this.pool.query(
      `SELECT g.id,g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.cards_sold AS "cardsSold",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.sale_modes AS "saleModes",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.bingo_at AS "bingoAt",g.loaded_at AS "loadedAt",g.archived_at AS "archivedAt",g.driver,g.phase,g.started_at AS "startedAt",g.cancel_reason AS "cancelReason",${this.statusSql} AS status,g.room_id AS "roomId",r.public_code AS "roomPublicCode",r.name AS "roomName",r.local_id AS "localId" FROM bingo_games g LEFT JOIN bingo_draws d ON d.game_id=g.id JOIN rooms r ON r.id=g.room_id INNER JOIN sales_point_rooms spr ON spr.room_id=r.id AND spr.sales_point_id=$1 WHERE ${filters.join(' AND ')} ORDER BY g.bingo_at DESC, g.public_code DESC LIMIT $${params.length}`,
      params,
    );
    return result.rows;
  }
  async get(id: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT g.id,g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.sale_modes AS "saleModes",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.bingo_at AS "bingoAt",g.loaded_at AS "loadedAt",g.archived_at AS "archivedAt",g.driver,g.phase,g.started_at AS "startedAt",g.cancel_reason AS "cancelReason",g.cards_sold AS "cardsSold",${this.statusSql} AS status,g.room_id AS "roomId",r.public_code AS "roomPublicCode",r.name AS "roomName" FROM bingo_games g LEFT JOIN bingo_draws d ON d.game_id=g.id JOIN rooms r ON r.id=g.room_id WHERE g.id=$1`,
      [id],
    );
    if (!result.rowCount) throw new BadRequestException('Jugada no encontrada');
    return result.rows[0];
  }
  async inventory(id: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT cards_sold AS "sold",(SELECT count(*)::int FROM bingo_card_catalog)-cards_sold AS "remaining",(SELECT count(*)::int FROM bingo_card_catalog) AS "total" FROM bingo_games WHERE id=$1`,
      [id],
    );
    if (!result.rowCount) throw new BadRequestException('Jugada no encontrada');
    return result.rows[0];
  }
  async listSales(id: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT sale_code AS "saleId",customer_document AS "document",quantity,range_start AS "rangeStart",range_end AS "rangeEnd",created_at AS "createdAt" FROM bingo_sales WHERE game_id=$1 ORDER BY created_at ASC`,
      [id],
    );
    return result.rows;
  }
  async registerWinners(
    id: string,
    input: {
      prizeType?: string;
      cards?: number[];
      bp?: number | null;
      bc?: number | null;
      calledNumbers?: number[];
    },
  ) {
    await this.prepare();
    const prizeType =
      input.prizeType === 'line' || input.prizeType === 'bingo'
        ? input.prizeType
        : null;
    if (!prizeType)
      throw new BadRequestException('El tipo de premio debe ser línea o bingo');
    const cards = Array.from(
      new Set(
        (input.cards ?? [])
          .map((value) => Number(value))
          .filter((value) => Number.isInteger(value) && value > 0),
      ),
    );
    if (!cards.length)
      throw new BadRequestException(
        'Debe indicar al menos un cartón ganador',
      );
    const gameResult = await this.pool.query(
      `SELECT g.id,g.organization_id AS "organizationId",g.room_id AS "roomId",r.name AS "roomName",g.public_code AS "publicCode",g.name,g.bingo_at AS "bingoAt",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize" FROM bingo_games g LEFT JOIN rooms r ON r.id=g.room_id WHERE g.id=$1`,
      [id],
    );
    if (!gameResult.rowCount)
      throw new BadRequestException('Jugada no encontrada');
    const game = gameResult.rows[0];
    const calledNumbers = Array.isArray(input.calledNumbers)
      ? input.calledNumbers.map((value) => Number(value)).filter((value) => Number.isInteger(value))
      : [];
    for (const cardNumber of cards) {
      const saleResult = await this.pool.query(
        `SELECT s.id AS "saleId",s.sale_code AS "saleCode",s.customer_document AS "customerDocument",s.quantity,s.range_start AS "rangeStart",s.range_end AS "rangeEnd",sp.id AS "salesPointId",sp.name AS "salesPointName",u.id AS "sellerUserId",u.full_name AS "sellerName",u.identification AS "sellerIdentification" FROM bingo_sales s LEFT JOIN cashier_shifts cs ON cs.id=s.cashier_shift_id LEFT JOIN sales_points sp ON sp.id=cs.sales_point_id LEFT JOIN users u ON u.id=cs.seller_user_id WHERE s.game_id=$1 AND $2 BETWEEN s.range_start AND s.range_end ORDER BY s.created_at DESC LIMIT 1`,
        [id, cardNumber],
      );
      const sale = saleResult.rows[0] ?? {};
      const document = sale.customerDocument
        ? String(sale.customerDocument)
        : null;
      let customer: {
        id?: string;
        fullName?: string | null;
        phone?: string | null;
        email?: string | null;
      } = {};
      if (document) {
        try {
          const customerResult = await this.pool.query(
            `SELECT id,full_name AS "fullName",phone,email FROM customers WHERE organization_id=$1 AND document=$2 LIMIT 1`,
            [game.organizationId, document],
          );
          customer = customerResult.rows[0] ?? {};
        } catch {
          customer = {};
        }
      }
      const seriesResult = await this.pool.query(
        `SELECT series_number AS "seriesNumber" FROM bingo_card_catalog WHERE card_number=$1`,
        [cardNumber],
      );
      await this.pool.query(
        `INSERT INTO bingo_winners (id,game_id,organization_id,room_id,room_name,game_public_code,game_name,game_bingo_at,prize_type,card_number,series_number,bp,bc,called_numbers,sale_id,sale_code,quantity,range_start,range_end,customer_id,customer_document,customer_name,customer_phone,customer_email,sales_point_id,sales_point_name,seller_user_id,seller_name,seller_identification) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29) ON CONFLICT (game_id,prize_type,card_number) DO UPDATE SET bp=EXCLUDED.bp,bc=EXCLUDED.bc,called_numbers=EXCLUDED.called_numbers,sale_id=COALESCE(EXCLUDED.sale_id,bingo_winners.sale_id),sale_code=COALESCE(EXCLUDED.sale_code,bingo_winners.sale_code),quantity=COALESCE(EXCLUDED.quantity,bingo_winners.quantity),range_start=COALESCE(EXCLUDED.range_start,bingo_winners.range_start),range_end=COALESCE(EXCLUDED.range_end,bingo_winners.range_end),customer_id=COALESCE(EXCLUDED.customer_id,bingo_winners.customer_id),customer_document=COALESCE(EXCLUDED.customer_document,bingo_winners.customer_document),customer_name=COALESCE(EXCLUDED.customer_name,bingo_winners.customer_name),customer_phone=COALESCE(EXCLUDED.customer_phone,bingo_winners.customer_phone),customer_email=COALESCE(EXCLUDED.customer_email,bingo_winners.customer_email),sales_point_id=COALESCE(EXCLUDED.sales_point_id,bingo_winners.sales_point_id),sales_point_name=COALESCE(EXCLUDED.sales_point_name,bingo_winners.sales_point_name),seller_user_id=COALESCE(EXCLUDED.seller_user_id,bingo_winners.seller_user_id),seller_name=COALESCE(EXCLUDED.seller_name,bingo_winners.seller_name),seller_identification=COALESCE(EXCLUDED.seller_identification,bingo_winners.seller_identification)`,
        [
          randomUUID(),
          id,
          game.organizationId,
          game.roomId,
          game.roomName,
          game.publicCode,
          game.name,
          game.bingoAt,
          prizeType,
          cardNumber,
          seriesResult.rows[0]?.seriesNumber ?? null,
          input.bp ?? null,
          input.bc ?? null,
          JSON.stringify(calledNumbers),
          sale.saleId ?? null,
          sale.saleCode ?? null,
          sale.quantity ?? null,
          sale.rangeStart ?? null,
          sale.rangeEnd ?? null,
          customer.id ?? null,
          document,
          customer.fullName ?? null,
          customer.phone ?? null,
          customer.email ?? null,
          sale.salesPointId ?? null,
          sale.salesPointName ?? null,
          sale.sellerUserId ?? null,
          sale.sellerName ?? null,
          sale.sellerIdentification ?? null,
        ],
      );
    }
    const winnersResult = await this.pool.query(
      `SELECT card_number AS "cardNumber" FROM bingo_winners WHERE game_id=$1 AND prize_type=$2 ORDER BY card_number ASC`,
      [id, prizeType],
    );
    const winnerCards = winnersResult.rows.map((row) =>
      Number(row.cardNumber),
    );
    const total =
      Number(prizeType === 'line' ? game.linePrize : game.bingoPrize) || 0;
    const totalCents = Math.round(total * 100);
    const count = winnerCards.length;
    const baseCents = count ? Math.floor(totalCents / count) : 0;
    for (let index = 0; index < winnerCards.length; index += 1) {
      const shareCents =
        index === winnerCards.length - 1
          ? totalCents - baseCents * (winnerCards.length - 1)
          : baseCents;
      await this.pool.query(
        `UPDATE bingo_winners SET prize_total=$1,winners_count=$2,prize_share=$3 WHERE game_id=$4 AND prize_type=$5 AND card_number=$6`,
        [
          total.toFixed(2),
          count,
          (shareCents / 100).toFixed(2),
          id,
          prizeType,
          winnerCards[index],
        ],
      );
    }
    return this.listWinners(id);
  }
  async listWinners(id: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT prize_type AS "prizeType",card_number AS "cardNumber",series_number AS "seriesNumber",bp,bc,called_numbers AS "calledNumbers",sale_id AS "saleId",sale_code AS "saleCode",quantity,range_start AS "rangeStart",range_end AS "rangeEnd",customer_document AS "customerDocument",customer_name AS "customerName",customer_phone AS "customerPhone",customer_email AS "customerEmail",sales_point_id AS "salesPointId",sales_point_name AS "salesPointName",seller_user_id AS "sellerUserId",seller_name AS "sellerName",seller_identification AS "sellerIdentification",prize_total AS "prizeTotal",winners_count AS "winnersCount",prize_share AS "prizeShare",won_at AS "wonAt" FROM bingo_winners WHERE game_id=$1 ORDER BY prize_type DESC,card_number ASC`,
      [id],
    );
    return result.rows;
  }
  async listWinnersReport(salesPointId: string | undefined, from: string, to: string, organizationId?: string, actor?: { sub?: string; roles?: string[] }) {
    if (!from || !to || (!salesPointId && !organizationId))
      throw new BadRequestException('Organización, punto de venta y fechas son obligatorios');
    await this.prepare();
    const roles = actor?.roles ?? [];
    const platform = roles.some((role) => ['INGENIERIA', 'SUPER_ADMIN'].includes(role));
    if (!platform) {
      if (!actor?.sub) throw new ForbiddenException('Sesión inválida');
      if (salesPointId) {
        const access = await this.pool.query(`SELECT 1 FROM sales_points sp WHERE sp.id=$1 AND ($2::uuid IS NULL OR sp.organization_id=$2::uuid) AND (EXISTS (SELECT 1 FROM users u WHERE u.id=$3 AND u.sales_point_id=sp.id) OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id=$3 AND m.organization_id=sp.organization_id AND m.status='ACTIVE'))`, [salesPointId, organizationId ?? null, actor.sub]);
        if (!access.rowCount) throw new ForbiddenException('No tiene acceso a este punto de venta');
      } else {
        const access = await this.pool.query(`SELECT 1 FROM memberships WHERE user_id=$1 AND organization_id=$2 AND status='ACTIVE'`, [actor.sub, organizationId]);
        if (!access.rowCount) throw new ForbiddenException('No tiene acceso a esta organización');
      }
    }
    const result = await this.pool.query(
      `SELECT game_public_code AS "gamePublicCode",game_bingo_at AS "gameBingoAt",room_name AS "roomName",prize_type AS "prizeType",card_number AS "cardNumber",prize_share AS "prizeShare",prize_total AS "prizeTotal",customer_name AS "customerName",customer_document AS "customerDocument",customer_phone AS "customerPhone",sales_point_id AS "salesPointId",sales_point_name AS "salesPointName",payment_status AS "paymentStatus",paid_at AS "paidAt" FROM bingo_winners WHERE ($1::uuid IS NULL OR sales_point_id=$1::uuid) AND game_bingo_at >= $2::date AND game_bingo_at < ($3::date + interval '1 day') AND ($4::uuid IS NULL OR organization_id=$4::uuid) ORDER BY game_bingo_at DESC, CASE WHEN prize_type='line' THEN 0 ELSE 1 END, card_number ASC`,
      [salesPointId || null, from, to, organizationId ?? null],
    );
    return result.rows;
  }
  async payWinners(items: Array<{ gamePublicCode?: string; prizeType?: string; cardNumber?: number; customerDocument?: string }>, paidByUserId?: string, salesPointId?: string) {
    if (!items?.length) throw new BadRequestException('Debes seleccionar al menos un premio');
    await this.prepare();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const paidAt = new Date();
      for (const item of items) {
        if (!item.gamePublicCode || !['line', 'bingo'].includes(item.prizeType ?? '') || !Number.isInteger(Number(item.cardNumber))) {
          throw new BadRequestException('Premio inválido');
        }
        const result = await client.query(
          `UPDATE bingo_winners SET payment_status='PAGADO', paid_at=$1, paid_by_user_id=$2 WHERE game_public_code=$3 AND prize_type=$4 AND card_number=$5 AND ($6::text IS NULL OR customer_document=$6) AND ($7::uuid IS NULL OR sales_point_id=$7::uuid) RETURNING payment_status AS "paymentStatus",paid_at AS "paidAt"`,
          [paidAt, paidByUserId || null, item.gamePublicCode, item.prizeType, Number(item.cardNumber), item.customerDocument || null, salesPointId || null],
        );
        if (!result.rowCount) throw new BadRequestException(`No se encontró el premio ${item.gamePublicCode}-${item.cardNumber}`);
      }
      await client.query('COMMIT');
      return { paymentStatus: 'PAGADO', paidAt };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  async listCards(id: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT DISTINCT cat.series_number AS "seriesNumber",cat.card_number AS "cardNumber",cat.grid,true AS sold
       FROM bingo_sales s
       JOIN bingo_card_catalog cat ON cat.card_number BETWEEN s.range_start AND s.range_end
       WHERE s.game_id=$1
       ORDER BY cat.card_number ASC`,
      [id],
    );
    return result.rows;
  }
  async listWinnerCards(id: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT w.prize_type AS "prizeType",w.card_number AS "cardNumber",cat.grid AS grid
       FROM bingo_winners w
       LEFT JOIN bingo_card_catalog cat ON cat.card_number=w.card_number
       WHERE w.game_id=$1
       ORDER BY w.prize_type ASC,w.card_number ASC`,
      [id],
    );
    return result.rows.filter((row) => row.grid != null);
  }
  async replayDraw(gameId: string) {
    await this.prepare();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(gameId)) return null;
    const result = await this.pool.query(
      `SELECT g.id,g.room_id AS "roomId",g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.line_percent AS "linePercent",g.bingo_percent AS "bingoPercent",g.bingo_at AS "bingoAt",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.cards_sold AS "cardsSold",g.loaded_at AS "loadedAt",g.archived_at AS "archivedAt",g.driver,g.phase,g.started_at AS "startedAt",g.cancel_reason AS "cancelReason",r.name AS "roomName",d.started,d.finished,d.current,d.called_numbers AS "calledNumbers",d.line_bp AS "lineBp",d.line_bc AS "lineBc",d.bingo_bp AS "bingoBp",d.bingo_bc AS "bingoBc",d.cut,d.cut_reason AS "cutReason",d.bingo_detected_at AS "bingoDetectedAt",d.finish_at AS "finishAt",d.archive_at AS "archiveAt",d.updated_at AS "updatedAt" FROM bingo_games g JOIN rooms r ON r.id=g.room_id LEFT JOIN bingo_draws d ON d.game_id=g.id WHERE g.id=$1`,
      [gameId],
    );
    return result.rows[0] ?? null;
  }
  async activeLocalDraw(localId: string) {
    await this.prepare();
    const isVirtual = localId === 'virtual';
    if (!isVirtual && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(localId)) return null;
    const result = await this.pool.query(
      `SELECT g.id,g.room_id AS "roomId",g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.line_percent AS "linePercent",g.bingo_percent AS "bingoPercent",g.bingo_at AS "bingoAt",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.cards_sold AS "cardsSold",g.loaded_at AS "loadedAt",g.archived_at AS "archivedAt",g.driver,g.phase,g.started_at AS "startedAt",g.cancel_reason AS "cancelReason",r.name AS "roomName",d.started,d.finished,d.current,d.called_numbers AS "calledNumbers",d.line_bp AS "lineBp",d.line_bc AS "lineBc",d.bingo_bp AS "bingoBp",d.bingo_bc AS "bingoBc",d.cut,d.cut_reason AS "cutReason",d.bingo_detected_at AS "bingoDetectedAt",d.finish_at AS "finishAt",d.archive_at AS "archiveAt",d.updated_at AS "updatedAt" FROM bingo_games g JOIN rooms r ON r.id=g.room_id LEFT JOIN bingo_draws d ON d.game_id=g.id WHERE ${isVirtual ? 'r.local_id IS NULL' : 'r.local_id=$1'} AND g.canceled=false AND g.archived_at IS NULL AND g.loaded_at IS NOT NULL AND COALESCE(d.finished,false)=false AND g.bingo_at >= now() - interval '30 minutes' ORDER BY g.loaded_at DESC LIMIT 1`,
      isVirtual ? [] : [localId],
    );
    return result.rows[0] ?? null;
  }
  async localLastFinishedDraw(localId: string) {
    await this.prepare();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(localId)) return null;
    const result = await this.pool.query(
      `SELECT g.id,g.room_id AS "roomId",g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.line_percent AS "linePercent",g.bingo_percent AS "bingoPercent",g.bingo_at AS "bingoAt",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.cards_sold AS "cardsSold",g.loaded_at AS "loadedAt",g.archived_at AS "archivedAt",g.driver,g.phase,g.started_at AS "startedAt",g.cancel_reason AS "cancelReason",r.name AS "roomName",d.started,d.finished,d.current,d.called_numbers AS "calledNumbers",d.line_bp AS "lineBp",d.line_bc AS "lineBc",d.bingo_bp AS "bingoBp",d.bingo_bc AS "bingoBc",d.cut,d.cut_reason AS "cutReason",d.bingo_detected_at AS "bingoDetectedAt",d.finish_at AS "finishAt",d.archive_at AS "archiveAt",d.updated_at AS "updatedAt" FROM bingo_games g JOIN rooms r ON r.id=g.room_id JOIN bingo_draws d ON d.game_id=g.id WHERE r.local_id=$1 AND g.archived_at IS NULL AND COALESCE(d.finished,false)=true AND d.updated_at > now() - interval '30 minutes' ORDER BY d.updated_at DESC LIMIT 1`,
      [localId],
    );
    return result.rows[0] ?? null;
  }
  async activeRoomDraw(roomId: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT g.id,g.room_id AS "roomId",g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.line_percent AS "linePercent",g.bingo_percent AS "bingoPercent",g.bingo_at AS "bingoAt",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.cards_sold AS "cardsSold",g.loaded_at AS "loadedAt",g.archived_at AS "archivedAt",g.driver,g.phase,g.started_at AS "startedAt",g.cancel_reason AS "cancelReason",r.name AS "roomName",d.started,d.finished,d.current,d.called_numbers AS "calledNumbers",d.line_bp AS "lineBp",d.line_bc AS "lineBc",d.bingo_bp AS "bingoBp",d.bingo_bc AS "bingoBc",d.cut,d.cut_reason AS "cutReason",d.bingo_detected_at AS "bingoDetectedAt",d.finish_at AS "finishAt",d.archive_at AS "archiveAt",d.updated_at AS "updatedAt" FROM bingo_games g JOIN rooms r ON r.id=g.room_id LEFT JOIN bingo_draws d ON d.game_id=g.id WHERE r.id=$1 AND g.canceled=false AND g.archived_at IS NULL AND g.loaded_at IS NOT NULL AND COALESCE(d.finished,false)=false AND g.bingo_at >= now() - interval '30 minutes' ORDER BY g.loaded_at DESC LIMIT 1`,
      [roomId],
    );
    return result.rows[0] ?? null;
  }
  async roomLastFinishedDraw(roomId: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT g.id,g.room_id AS "roomId",g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.line_percent AS "linePercent",g.bingo_percent AS "bingoPercent",g.bingo_at AS "bingoAt",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.cards_sold AS "cardsSold",g.loaded_at AS "loadedAt",g.archived_at AS "archivedAt",g.driver,g.phase,g.started_at AS "startedAt",g.cancel_reason AS "cancelReason",r.name AS "roomName",d.started,d.finished,d.current,d.called_numbers AS "calledNumbers",d.line_bp AS "lineBp",d.line_bc AS "lineBc",d.bingo_bp AS "bingoBp",d.bingo_bc AS "bingoBc",d.cut,d.cut_reason AS "cutReason",d.bingo_detected_at AS "bingoDetectedAt",d.finish_at AS "finishAt",d.archive_at AS "archiveAt",d.updated_at AS "updatedAt" FROM bingo_games g JOIN rooms r ON r.id=g.room_id JOIN bingo_draws d ON d.game_id=g.id WHERE r.id=$1 AND g.archived_at IS NULL AND COALESCE(d.finished,false)=true AND d.updated_at > now() - interval '30 minutes' ORDER BY d.updated_at DESC LIMIT 1`,
      [roomId],
    );
    return result.rows[0] ?? null;
  }
  async nextLocalGame(localId: string) {
    await this.prepare();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(localId)) return null;
    const result = await this.pool.query(
      `SELECT g.id,g.public_code AS "publicCode",g.name,g.bingo_at AS "bingoAt",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.cards_sold AS "cardsSold" FROM bingo_games g JOIN rooms r ON r.id=g.room_id WHERE r.local_id=$1 AND g.canceled=false AND g.archived_at IS NULL AND g.loaded_at IS NULL AND g.bingo_at > now() AND (g.cards_sold > 0 OR now() < g.sale_close_at) ORDER BY g.bingo_at ASC LIMIT 1`,
      [localId],
    );
    return result.rows[0] ?? null;
  }
  async nextRoomGame(roomId: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT g.id,g.public_code AS "publicCode",g.name,g.bingo_at AS "bingoAt",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.cards_sold AS "cardsSold" FROM bingo_games g WHERE g.room_id=$1 AND g.canceled=false AND g.archived_at IS NULL AND g.loaded_at IS NULL AND g.bingo_at > now() AND (g.cards_sold > 0 OR now() < g.sale_close_at) ORDER BY g.bingo_at ASC LIMIT 1`,
      [roomId],
    );
    return result.rows[0] ?? null;
  }
  async selectLocalDraw(localId: string, gameId?: string) {
    await this.prepare();
    if (!gameId) throw new BadRequestException('La jugada es obligatoria');
    const isVirtual = localId === 'virtual' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(localId);
    const game = await this.pool.query(
      isVirtual
        ? `SELECT g.id,g.room_id AS "roomId" FROM bingo_games g JOIN rooms r ON r.id=g.room_id WHERE g.id=$1 AND r.local_id IS NULL`
        : `SELECT g.id,g.room_id AS "roomId" FROM bingo_games g JOIN rooms r ON r.id=g.room_id WHERE g.id=$1 AND r.local_id=$2`,
      isVirtual ? [gameId] : [gameId, localId],
    );
    if (!game.rowCount)
      throw new BadRequestException(
        isVirtual
          ? 'La jugada no pertenece a una sala virtual'
          : 'La jugada no pertenece a la sala',
      );
    const roomId = String(game.rows[0].roomId);
    // La selección manual gana siempre: pasa a ser la única jugada al aire de
    // la sala y arranca con el tablero limpio.
    await this.pool.query(
      `UPDATE bingo_games SET archived_at=now(), phase='FINALIZADA' WHERE room_id=$1 AND id<>$2 AND loaded_at IS NOT NULL AND archived_at IS NULL`,
      [roomId, gameId],
    );
    await this.pool.query(
      `UPDATE bingo_games SET loaded_at=now(), driver='MANUAL', archived_at=NULL, canceled=false, phase='ESPERA' WHERE id=$1`,
      [gameId],
    );
    await this.pool.query(
      `INSERT INTO bingo_draws (game_id,started,finished,current,called_numbers,updated_at) VALUES ($1,false,false,NULL,'[]'::jsonb,now()) ON CONFLICT (game_id) DO UPDATE SET started=false,finished=false,current=NULL,called_numbers='[]'::jsonb,line_bp=NULL,line_bc=NULL,bingo_bp=NULL,bingo_bc=NULL,called_at=NULL,bingo_detected_at=NULL,finish_at=NULL,archive_at=NULL,cut=false,cut_reason=NULL,updated_at=now()`,
      [gameId],
    );
    return isVirtual ? this.activeRoomDraw(roomId) : this.activeLocalDraw(localId);
  }
  private async audit(
    client: PoolClient,
    roomId: string | null,
    gameId: string,
    event: string,
    details: Record<string, unknown> = {},
  ) {
    try {
      await client.query(
        `INSERT INTO draw_engine_events (id,game_id,room_id,event,details) VALUES ($1,$2,$3,$4,$5)`,
        [randomUUID(), gameId, roomId, event, JSON.stringify(details)],
      );
    } catch {
      // La auditoría no debe impedir una operación ya validada.
    }
  }

  /**
   * Fuerza el inicio de una jugada desde la lista de jugadas. La ventana se
   * valida con la hora del servidor: entre 1 y 10 minutos después de la hora
   * programada. Todo (cargar, reemplazar, reiniciar el sorteo y arrancar) se
   * hace en una sola transacción para que OBS vea siempre un estado coherente.
   */
  async forceStart(
    id: string,
    input: { localId?: string; replace?: boolean } = {},
  ) {
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidPattern.test(id))
      throw new BadRequestException('La jugada no es válida');
    await this.prepare();
    const client = await this.pool.connect();
    let committed = false;
    try {
      // Mismo lock que el motor: fuerza y tick no pueden pisarse.
      await client.query('BEGIN');
      await client.query(`SELECT pg_advisory_xact_lock(744018730)`);
      const result = await client.query<{
        id: string;
        roomId: string;
        localId: string | null;
        publicCode: string;
        name: string;
        bingoAt: string;
        startedAt: string | null;
        cardsSold: number;
        canceled: boolean;
        archivedAt: string | null;
        drawStarted: boolean;
        drawFinished: boolean;
        current: number | null;
        calledNumbers: number[];
        serverNow: string;
      }>(
        `SELECT g.id,g.room_id AS "roomId",r.local_id AS "localId",g.public_code AS "publicCode",g.name,g.bingo_at AS "bingoAt",g.started_at AS "startedAt",g.cards_sold AS "cardsSold",g.canceled,g.archived_at AS "archivedAt",COALESCE(d.started,false) AS "drawStarted",COALESCE(d.finished,false) AS "drawFinished",d.current,COALESCE(d.called_numbers,'[]'::jsonb) AS "calledNumbers",now() AS "serverNow" FROM bingo_games g JOIN rooms r ON r.id=g.room_id LEFT JOIN bingo_draws d ON d.game_id=g.id WHERE g.id=$1 FOR UPDATE OF g`,
        [id],
      );
      const game = result.rows[0];
      if (!game) throw new BadRequestException('Jugada no encontrada');
      const providedLocal = String(input.localId ?? '').trim();
      const isVirtual = providedLocal === 'virtual' || !uuidPattern.test(providedLocal);
      if (providedLocal && !isVirtual && game.localId !== providedLocal)
        throw new BadRequestException('La jugada no pertenece a este local');

      const alreadyStarted = Boolean(
        game.startedAt ||
          game.drawStarted ||
          game.drawFinished ||
          game.current != null ||
          (Array.isArray(game.calledNumbers) && game.calledNumbers.length > 0),
      );
      if (game.canceled || game.archivedAt || alreadyStarted)
        throw new BadRequestException('La jugada ya inició o ya está cerrada');
      if (Number(game.cardsSold) <= 0)
        throw new BadRequestException('No se puede iniciar una jugada sin ventas');

      const serverNow = Date.parse(game.serverNow);
      const scheduledAt = Date.parse(game.bingoAt);
      const elapsed = serverNow - scheduledAt;
      if (elapsed < 60_000) {
        throw new BadRequestException({
          code: 'VENTANA_NO_DISPONIBLE',
          message: 'El forzado se habilita 1 minuto después de la hora programada.',
        });
      }
      if (elapsed > 10 * 60_000) {
        // Cierre automático con motivo, aunque el motor no haya hecho aún su tick.
        await client.query(
          `UPDATE bingo_games SET canceled=true,phase='EXPIRADA',cancel_reason='NO_INICIO',archived_at=COALESCE(archived_at,now()),loaded_at=NULL WHERE id=$1`,
          [id],
        );
        await client.query(
          `INSERT INTO bingo_draws (game_id) VALUES ($1) ON CONFLICT (game_id) DO UPDATE SET finished=true,cut=true,cut_reason='NO_INICIO',archive_at=COALESCE(archive_at,now()),updated_at=now()`,
          [id],
        );
        await this.audit(client, game.roomId, id, 'EXPIRED', {
          reason: 'NO_INICIO',
          scheduledAt: game.bingoAt,
          forcedAt: game.serverNow,
        });
        await client.query('COMMIT');
        committed = true;
        throw new BadRequestException({
          code: 'VENTANA_EXPIRADA',
          message: 'La jugada superó los 10 minutos de espera y fue cerrada por no inicio.',
        });
      }

      const active = await client.query<{
        id: string;
        publicCode: string;
        name: string;
      }>(
        `SELECT g.id,g.public_code AS "publicCode",g.name FROM bingo_games g WHERE g.room_id=$1 AND g.id<>$2 AND g.canceled=false AND g.archived_at IS NULL AND g.loaded_at IS NOT NULL ORDER BY g.loaded_at DESC LIMIT 1`,
        [game.roomId, id],
      );
      const onAir = active.rows[0];
      if (onAir && !input.replace) {
        throw new BadRequestException({
          code: 'OTRA_JUGADA_AL_AIRE',
          message: `Ya hay una jugada al aire: ${onAir.publicCode} · ${onAir.name}. Confirma si deseas reemplazarla.`,
          gameId: onAir.id,
          gameName: `${onAir.publicCode} · ${onAir.name}`,
        });
      }
      if (onAir) {
        await client.query(
          `UPDATE bingo_games SET archived_at=now(),phase='FINALIZADA' WHERE id=$1`,
          [onAir.id],
        );
        await client.query(
          `UPDATE bingo_draws SET archive_at=COALESCE(archive_at,now()),updated_at=now() WHERE game_id=$1`,
          [onAir.id],
        );
        await this.audit(client, game.roomId, onAir.id, 'REPLACED', {
          byGameId: id,
          byPublicCode: game.publicCode,
        });
      }

      await client.query(
        `UPDATE bingo_games SET loaded_at=now(),driver='AUTO',archived_at=NULL,canceled=false,cancel_reason=NULL,started_at=COALESCE(started_at,now()),phase='EN JUEGO' WHERE id=$1`,
        [id],
      );
      await client.query(
        `INSERT INTO bingo_draws (game_id,started,finished,current,called_numbers,updated_at) VALUES ($1,true,false,NULL,'[]'::jsonb,now()) ON CONFLICT (game_id) DO UPDATE SET started=true,finished=false,current=NULL,called_numbers='[]'::jsonb,line_bp=NULL,line_bc=NULL,bingo_bp=NULL,bingo_bc=NULL,called_at=NULL,bingo_detected_at=NULL,finish_at=NULL,archive_at=NULL,cut=false,cut_reason=NULL,updated_at=now()`,
        [id],
      );
      await this.audit(client, game.roomId, id, 'FORCE_START', {
        scheduledAt: game.bingoAt,
        forcedAt: game.serverNow,
        delaySeconds: Math.floor(elapsed / 1000),
        publicCode: game.publicCode,
        replacedGameId: onAir?.id ?? null,
      });
      await client.query('COMMIT');
      committed = true;
      return {
        ...(await this.get(id)),
        draw: await this.drawState(id),
        forced: true,
        replacedGameId: onAir?.id ?? null,
      };
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async clearLocalDraw(localId: string, gameId?: string) {
    await this.prepare();
    const isVirtual =
      localId === 'virtual' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(localId);
    if (gameId) {
      const result = await this.pool.query<{ id: string }>(
        `UPDATE bingo_games g SET loaded_at=NULL, driver='AUTO', phase='PROGRAMADO' FROM rooms r WHERE r.id=g.room_id AND g.id=$1 AND ${isVirtual ? 'r.local_id IS NULL' : 'r.local_id=$2'} AND g.archived_at IS NULL RETURNING g.id`,
        isVirtual ? [gameId] : [gameId, localId],
      );
      if (!result.rowCount)
        throw new BadRequestException('La jugada no está cargada en esta sala');
      return { cleared: result.rows.map((row) => row.id) };
    }
    const result = await this.pool.query<{ id: string }>(
      `UPDATE bingo_games g SET loaded_at=NULL, driver='AUTO', phase='PROGRAMADO' FROM rooms r WHERE r.id=g.room_id AND ${isVirtual ? 'r.local_id IS NULL' : 'r.local_id=$1'} AND g.loaded_at IS NOT NULL AND g.archived_at IS NULL RETURNING g.id`,
      isVirtual ? [] : [localId],
    );
    return { cleared: result.rows.map((row) => row.id) };
  }
  async drawState(id: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT game_id AS "gameId",started,finished,current,called_numbers AS "calledNumbers",line_bp AS "lineBp",line_bc AS "lineBc",bingo_bp AS "bingoBp",bingo_bc AS "bingoBc" FROM bingo_draws WHERE game_id=$1`,
      [id],
    );
    return (
      result.rows[0] ?? {
        gameId: id,
        started: false,
        finished: false,
        current: null,
        calledNumbers: [],
      }
    );
  }
  async archiveGame(id: string) {
    await this.prepare();
    const result = await this.pool.query(
      `UPDATE bingo_games SET archived_at=now(), loaded_at=NULL, phase='FINALIZADA' WHERE id=$1 AND loaded_at IS NOT NULL AND archived_at IS NULL RETURNING id`,
      [id],
    );
    return { archived: (result.rowCount ?? 0) > 0, id };
  }
  async updateDraw(
    id: string,
    input: {
      started?: boolean;
      finished?: boolean;
      current?: number | null;
      calledNumbers?: number[];
      lineBp?: number | null;
      lineBc?: number | null;
      bingoBp?: number | null;
      bingoBc?: number | null;
    },
  ) {
    await this.prepare();
    await this.pool.query(
      `INSERT INTO bingo_draws (game_id) VALUES ($1) ON CONFLICT (game_id) DO NOTHING`,
      [id],
    );
    const values: unknown[] = [id];
    const sets: string[] = [];
    const assign = (column: string, value: unknown) => {
      values.push(value);
      sets.push(`${column}=$${values.length}`);
    };
    if (input.started !== undefined) assign('started', input.started);
    if (input.finished !== undefined) assign('finished', input.finished);
    if (input.current !== undefined) assign('current', input.current);
    if (input.calledNumbers !== undefined)
      assign('called_numbers', JSON.stringify(input.calledNumbers ?? []));
    if (input.lineBp !== undefined) assign('line_bp', input.lineBp);
    if (input.lineBc !== undefined) assign('line_bc', input.lineBc);
    if (input.bingoBp !== undefined) assign('bingo_bp', input.bingoBp);
    if (input.bingoBc !== undefined) assign('bingo_bc', input.bingoBc);
    if (sets.length) {
      await this.pool.query(
        `UPDATE bingo_draws SET ${sets.join(',')},updated_at=now() WHERE game_id=$1`,
        values,
      );
    }
    if (input.started === true) {
      await this.pool.query(
        `UPDATE bingo_games SET started_at=COALESCE(started_at,now()) WHERE id=$1`,
        [id],
      );
    }
    const result = await this.pool.query(
      `SELECT game_id AS "gameId",started,finished,current,called_numbers AS "calledNumbers",line_bp AS "lineBp",line_bc AS "lineBc",bingo_bp AS "bingoBp",bingo_bc AS "bingoBc" FROM bingo_draws WHERE game_id=$1`,
      [id],
    );
    return result.rows[0];
  }
  async sell(
    id: string,
    input: { quantity?: number; saleMode?: 'carton'|'mediaSerie'|'serie'; customerId?: string; document?: string; cashierShiftId?: string; sellerUserId?: string },
  ) {
    await this.prepare();
    const saleCode = await this.pool.query(
      "SELECT lpad(nextval('sale_transaction_seq')::text,6,'0') AS code",
    );
    const saleId = 'V' + saleCode.rows[0].code;
    const quantity = Number(input.quantity);
    if (!Number.isInteger(quantity) || quantity < 1)
      throw new BadRequestException(
        'La cantidad de cartones debe ser un entero positivo',
      );
    if (input.saleMode && !['carton', 'mediaSerie', 'serie'].includes(input.saleMode))
      throw new BadRequestException('Modalidad de venta inválida');
    const unitQuantity = input.saleMode === 'mediaSerie' ? 3 : input.saleMode === 'serie' ? 6 : 1;
    if (input.saleMode && quantity % unitQuantity !== 0)
      throw new BadRequestException(`La modalidad seleccionada debe venderse en múltiplos de ${unitQuantity} cartones`);
    const gameRoom = await this.pool.query(`SELECT r.local_id AS "localId", g.organization_id AS "organizationId" FROM bingo_games g JOIN rooms r ON r.id=g.room_id WHERE g.id=$1`, [id]);
    const isVirtual = (gameRoom.rowCount ?? 0) > 0 && gameRoom.rows[0].localId === null;
    if (isVirtual && !input.sellerUserId) throw new BadRequestException('No se pudo identificar al vendedor');
    if (!isVirtual && input.sellerUserId) {
      const member = await this.pool.query(`SELECT 1 FROM memberships WHERE user_id=$1 AND organization_id=$2 AND status='ACTIVE'`, [input.sellerUserId, gameRoom.rows[0].organizationId]);
      if (!member.rowCount) throw new BadRequestException('El vendedor no pertenece a la organización de la jugada');
    }
    let cashierShiftId = isVirtual ? undefined : input.cashierShiftId;
    if (!cashierShiftId && input.sellerUserId) {
      if (isVirtual) {
        const seller = await this.pool.query(`
          SELECT sp.id, sp.organization_id AS "organizationId", sp.is_active AS "isActive"
          FROM users u INNER JOIN sales_points sp ON sp.id=u.sales_point_id
          WHERE u.id=$1
        `, [input.sellerUserId]);
        if (!seller.rowCount) throw new BadRequestException('El usuario no tiene un punto de venta asignado');
        if (!seller.rows[0].isActive) throw new BadRequestException('El punto de venta está inactivo');
        const pointId = seller.rows[0].id;
        const assigned = await this.pool.query(`
          SELECT 1 FROM sales_point_rooms spr
          JOIN bingo_games g ON g.room_id=spr.room_id
          JOIN rooms r ON r.id=g.room_id
          WHERE g.id=$1 AND spr.sales_point_id=$2 AND r.organization_id=$3
        `, [id, pointId, seller.rows[0].organizationId]);
        if (!assigned.rowCount) throw new BadRequestException('La jugada no está asignada al punto de venta del vendedor');
        const pointShift = await this.pool.query(`SELECT id FROM cashier_shifts WHERE sales_point_id=$1 AND status='ABIERTA' ORDER BY opened_at DESC LIMIT 1`, [pointId]);
        cashierShiftId = pointShift.rows[0]?.id;
        if (!cashierShiftId) {
          const created = await this.pool.query(`INSERT INTO cashier_shifts (id,organization_id,sales_point_id,seller_user_id) VALUES ($1,$2,$3,$4) RETURNING id`, [randomUUID(), seller.rows[0].organizationId, pointId, input.sellerUserId]);
          cashierShiftId = created.rows[0].id;
        }
      } else {
        const shift = await this.pool.query(`SELECT s.id FROM cashier_shifts s JOIN bingo_games g ON g.room_id IN (SELECT id FROM rooms WHERE local_id=s.local_id) WHERE g.id=$1 AND s.seller_user_id=$2 AND s.status='ABIERTA' ORDER BY s.opened_at DESC LIMIT 1`, [id, input.sellerUserId]);
        cashierShiftId = shift.rows[0]?.id;
        if (!cashierShiftId) {
          const local = await this.pool.query(`SELECT r.local_id AS "localId", l.organization_id AS "organizationId" FROM bingo_games g JOIN rooms r ON r.id=g.room_id JOIN locals l ON l.id=r.local_id WHERE g.id=$1`, [id]);
          if (local.rowCount) {
            const created = await this.pool.query(`INSERT INTO cashier_shifts (id,organization_id,local_id,seller_user_id) VALUES ($1,$2,$3,$4) RETURNING id`, [randomUUID(), local.rows[0].organizationId, local.rows[0].localId, input.sellerUserId]);
            cashierShiftId = created.rows[0].id;
          }
        }
      }
    }
    if (!cashierShiftId) throw new BadRequestException('Debe abrir una jornada de caja antes de vender');
    const shift = await this.pool.query(`SELECT id FROM cashier_shifts WHERE id=$1 AND status='ABIERTA'`, [cashierShiftId]);
    if (!shift.rowCount) throw new BadRequestException('La jornada de caja no está abierta');
    const result = await this.pool.query(
      `UPDATE bingo_games SET cards_sold=cards_sold+$1 WHERE id=$2 AND canceled=false AND archived_at IS NULL AND cards_sold+$1<=(SELECT count(*) FROM bingo_card_catalog) AND now()>=sale_open_at AND now()<sale_close_at AND (sale_modes->>$3)::boolean = true AND ($3 <> 'serie' OR cards_sold % 6 = 0) AND ($3 <> 'mediaSerie' OR (cards_sold % 6 = 0 AND $1 % 6 = 0) OR (cards_sold % 6 = 3 AND $1 % 6 = 3)) RETURNING cards_sold-$1+1 AS "rangeStart",cards_sold AS "rangeEnd",card_value AS "cardValue",total_prize AS "totalPrize",name`,
      [quantity, id, input.saleMode ?? 'carton'],
    );
    if (!result.rowCount)
      throw new BadRequestException(
        'No hay suficientes cartones disponibles o la venta está cerrada',
      );
    await this.pool.query(
      `INSERT INTO bingo_sales (id,sale_code,game_id,customer_document,quantity,range_start,range_end,sale_mode,cashier_shift_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        randomUUID(),
        saleId,
        id,
        input.document ?? null,
        quantity,
        result.rows[0].rangeStart,
        result.rows[0].rangeEnd,
        input.saleMode ?? 'carton',
        cashierShiftId,
      ],
    );
    const printLimit = input.saleMode === 'serie' ? 6 : Math.min(5, quantity);
    const cards = await this.pool.query(
      `SELECT card_number AS "cardNumber",series_number AS "seriesNumber",grid FROM bingo_card_catalog WHERE card_number BETWEEN $1 AND $2 ORDER BY card_number ASC LIMIT $3`,
      [result.rows[0].rangeStart, result.rows[0].rangeEnd, printLimit],
    );
    return { ...result.rows[0], saleId, saleMode: input.saleMode ?? 'carton', cards: cards.rows };
  }
  async update(id: string, input: { saleCloseAt?: string; bingoAt?: string }) {
    await this.prepare();
    const current = await this.pool.query(
      `SELECT g.id,g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.bingo_at AS "bingoAt",g.loaded_at AS "loadedAt",g.archived_at AS "archivedAt",g.room_id AS "roomId",r.draw_interval_minutes AS "drawIntervalMinutes",r.sale_close_lead_minutes AS "saleCloseLeadMinutes",r.load_lead_minutes AS "loadLeadMinutes" FROM bingo_games g JOIN rooms r ON r.id=g.room_id WHERE g.id=$1`,
      [id],
    );
    if (!current.rowCount)
      throw new BadRequestException('Jugada no encontrada');
    const game = current.rows[0];
    if (game.loadedAt || game.archivedAt)
      throw new BadRequestException('La jugada ya está o estuvo al aire y no se puede reprogramar');
    const lead = Number(game.saleCloseLeadMinutes ?? 3);
    const loadLead = Number(game.loadLeadMinutes ?? 2);
    const slot = Number(game.drawIntervalMinutes ?? 0);
    const bingoAt = input.bingoAt
      ? new Date(input.bingoAt)
      : new Date(game.bingoAt);
    const saleCloseAt = input.saleCloseAt
      ? new Date(input.saleCloseAt)
      : input.bingoAt
        ? new Date(bingoAt.getTime() - lead * 60 * 1000)
        : new Date(game.saleCloseAt);
    if (Number.isNaN(bingoAt.getTime()) || Number.isNaN(saleCloseAt.getTime()))
      throw new BadRequestException('Fecha u hora inválida');
    if (Date.now() > bingoAt.getTime() - 15 * 60 * 1000)
      throw new BadRequestException(
        'Solo se puede editar hasta 15 minutos antes de la hora de la jugada',
      );
    if (new Date(game.saleOpenAt).getTime() >= saleCloseAt.getTime())
      throw new BadRequestException(
        'El cierre de venta debe ser posterior a la apertura',
      );
    if (saleCloseAt.getTime() > bingoAt.getTime() - loadLead * 60 * 1000)
      throw new BadRequestException(
        `El cierre de venta debe ser al menos ${loadLead} minutos antes de la hora de la jugada`,
      );
    if (slot > 0) {
      const conflict = await this.pool.query(
        `SELECT id FROM bingo_games WHERE room_id=$1 AND canceled=false AND archived_at IS NULL AND id<>$2 AND bingo_at > $3::timestamptz - ($4 * interval '1 minute') AND bingo_at < $3::timestamptz + ($4 * interval '1 minute') LIMIT 1`,
        [game.roomId, id, bingoAt.toISOString(), slot],
      );
      if (conflict.rowCount)
        throw new BadRequestException(
          `Ya hay una jugada en esta sala dentro de la franja de ${slot} minutos`,
        );
    }
    const result = await this.pool.query(
      `UPDATE bingo_games SET sale_close_at=$1,bingo_at=$2 WHERE id=$3 RETURNING id,sale_close_at AS "saleCloseAt",bingo_at AS "bingoAt"`,
      [saleCloseAt.toISOString(), bingoAt.toISOString(), id],
    );
    return result.rows[0];
  }

  async cancel(id: string) { await this.prepare(); const result = await this.pool.query(`UPDATE bingo_games SET canceled=true WHERE id=$1 AND cards_sold=0 AND (started_at IS NULL) AND now() < sale_close_at RETURNING id`, [id]); if (!result.rowCount) throw new BadRequestException("Solo se pueden cancelar jugadas sin ventas y no iniciadas"); return { canceled: true, id }; }
  async remove(id: string) {
    await this.prepare();
    const current = await this.pool.query(
      `SELECT g.cards_sold AS "cardsSold", d.started, d.finished, now() < g.sale_close_at AS "beforeSaleClose" FROM bingo_games g LEFT JOIN bingo_draws d ON d.game_id=g.id WHERE g.id=$1`,
      [id],
    );
    if (!current.rowCount) throw new BadRequestException('Jugada no encontrada');
    const game = current.rows[0];
    if (!game.beforeSaleClose || Number(game.cardsSold) > 0 || game.started || game.finished)
      throw new BadRequestException('Solo se pueden eliminar jugadas programadas sin ventas');
    await this.pool.query(`DELETE FROM bingo_games WHERE id=$1`, [id]);
    return { deleted: true, id };
  }
}


