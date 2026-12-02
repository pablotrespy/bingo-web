import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

@Injectable()
export class GamesService {
  private readonly pool = new Pool({
    connectionString: process.env.DATABASE_URL,
  });
  private async prepare() {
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
      `CREATE TABLE IF NOT EXISTS bingo_sales (id uuid PRIMARY KEY, sale_code varchar(7) UNIQUE NOT NULL, game_id uuid NOT NULL REFERENCES bingo_games(id), customer_document text, quantity integer NOT NULL, range_start integer NOT NULL, range_end integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`,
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
    await this.pool.query(`CREATE INDEX IF NOT EXISTS bingo_sales_cashier_shift_idx ON bingo_sales(cashier_shift_id)`);
  }
  private readonly statusSql = `CASE WHEN g.canceled THEN 'CANCELADO' WHEN d.finished THEN 'FINALIZADA' WHEN g.started_at IS NOT NULL THEN 'EN JUEGO' WHEN now() < g.sale_open_at THEN 'PROGRAMADO' WHEN now() < g.sale_close_at THEN 'VENTA' WHEN g.cards_sold = 0 AND now() >= g.sale_close_at + interval '2 minutes' THEN 'CANCELADO' WHEN now() >= g.bingo_at + interval '10 minutes' THEN 'CANCELADO' ELSE 'VENTA CERRADA' END`;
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
      `SELECT id,local_id FROM rooms WHERE id=$1 AND organization_id=$2`,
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
    const result = await this.pool.query(
      `INSERT INTO bingo_games (id,organization_id,room_id,public_code,name,bingo_type,card_value,total_prize,line_prize,bingo_prize,line_percent,bingo_percent,sale_modes,sale_open_at,sale_close_at,bingo_at) VALUES ($1,$2,$3,lpad(nextval('bingo_game_code_seq')::text,6,'0'),$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id,public_code AS "publicCode",name,bingo_type AS "bingoType",card_value AS "cardValue",total_prize AS "totalPrize",line_prize AS "linePrize",bingo_prize AS "bingoPrize",line_percent AS "linePercent",bingo_percent AS "bingoPercent",sale_modes AS "saleModes",sale_open_at AS "saleOpenAt",sale_close_at AS "saleCloseAt",bingo_at AS "bingoAt",status,room_id AS "roomId"`,
      values,
    );
    return { ...result.rows[0], localId: room.rows[0].local_id };
  }
  async listOrganization(id: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT g.id,g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.cards_sold AS "cardsSold",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.sale_modes AS "saleModes",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.bingo_at AS "bingoAt",${this.statusSql} AS status,g.room_id AS "roomId",r.name AS "roomName" FROM bingo_games g LEFT JOIN bingo_draws d ON d.game_id=g.id JOIN rooms r ON r.id=g.room_id WHERE g.organization_id=$1 ORDER BY g.public_code ASC`,
      [id],
    );
    return result.rows;
  }
  async listLocal(id: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT g.id,g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.cards_sold AS "cardsSold",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.sale_modes AS "saleModes",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.bingo_at AS "bingoAt",${this.statusSql} AS status,g.room_id AS "roomId",r.public_code AS "roomPublicCode",r.name AS "roomName" FROM bingo_games g LEFT JOIN bingo_draws d ON d.game_id=g.id JOIN rooms r ON r.id=g.room_id WHERE r.local_id=$1 ORDER BY g.public_code ASC`,
      [id],
    );
    return result.rows;
  }
  async listSalesPoint(salesPointId: string) {
    await this.prepare();
    const point = await this.pool.query(`SELECT id, organization_id AS "organizationId", is_active AS "isActive" FROM sales_points WHERE id=$1`, [salesPointId]);
    if (!point.rowCount) throw new BadRequestException('Punto de venta no encontrado');
    if (!point.rows[0].isActive) throw new BadRequestException('El punto de venta está inactivo');
    const result = await this.pool.query(
      `SELECT g.id,g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.cards_sold AS "cardsSold",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.sale_modes AS "saleModes",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.bingo_at AS "bingoAt",${this.statusSql} AS status,g.room_id AS "roomId",r.public_code AS "roomPublicCode",r.name AS "roomName" FROM bingo_games g LEFT JOIN bingo_draws d ON d.game_id=g.id JOIN rooms r ON r.id=g.room_id INNER JOIN sales_point_rooms spr ON spr.room_id=r.id AND spr.sales_point_id=$1 WHERE r.organization_id=$2 ORDER BY g.public_code ASC`,
      [salesPointId, point.rows[0].organizationId],
    );
    return result.rows;
  }
  async get(id: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT g.id,g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.sale_modes AS "saleModes",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.bingo_at AS "bingoAt",g.cards_sold AS "cardsSold",${this.statusSql} AS status,g.room_id AS "roomId",r.public_code AS "roomPublicCode",r.name AS "roomName" FROM bingo_games g LEFT JOIN bingo_draws d ON d.game_id=g.id JOIN rooms r ON r.id=g.room_id WHERE g.id=$1`,
      [id],
    );
    if (!result.rowCount) throw new BadRequestException('Jugada no encontrada');
    return result.rows[0];
  }
  async inventory(id: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT cards_sold AS "sold",24000-cards_sold AS "remaining",24000 AS "total" FROM bingo_games WHERE id=$1`,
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
  async listCards(id: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT series_number AS "seriesNumber",card_number AS "cardNumber",grid,sold FROM bingo_cards WHERE game_id=$1 ORDER BY card_number ASC`,
      [id],
    );
    return result.rows;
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
      `UPDATE bingo_games SET cards_sold=cards_sold+$1 WHERE id=$2 AND cards_sold+$1<=24000 AND now()>=sale_open_at AND now()<sale_close_at AND (sale_modes->>$3)::boolean = true AND ($3 <> 'serie' OR cards_sold % 6 = 0) AND ($3 <> 'mediaSerie' OR (cards_sold % 6 = 0 AND $1 % 6 = 0) OR (cards_sold % 6 = 3 AND $1 % 6 = 3)) RETURNING cards_sold-$1+1 AS "rangeStart",cards_sold AS "rangeEnd",card_value AS "cardValue",total_prize AS "totalPrize",name`,
      [quantity, id, input.saleMode ?? 'carton'],
    );
    if (!result.rowCount)
      throw new BadRequestException(
        'No hay suficientes cartones disponibles o la venta está cerrada',
      );
    await this.pool.query(
      `INSERT INTO bingo_sales (id,sale_code,game_id,customer_document,quantity,range_start,range_end,cashier_shift_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        randomUUID(),
        saleId,
        id,
        input.document ?? null,
        quantity,
        result.rows[0].rangeStart,
        result.rows[0].rangeEnd,
        cashierShiftId,
      ],
    );
    return { ...result.rows[0], saleId };
  }
  async update(id: string, input: { saleCloseAt?: string; bingoAt?: string }) {
    await this.prepare();
    const current = await this.pool.query(
      `SELECT id,sale_close_at AS "saleCloseAt",bingo_at AS "bingoAt" FROM bingo_games WHERE id=$1`,
      [id],
    );
    if (!current.rowCount)
      throw new BadRequestException('Jugada no encontrada');
    const bingoAt = input.bingoAt
      ? new Date(input.bingoAt)
      : new Date(current.rows[0].bingoAt);
    const saleCloseAt = input.saleCloseAt
      ? new Date(input.saleCloseAt)
      : new Date(current.rows[0].saleCloseAt);
    if (Number.isNaN(bingoAt.getTime()) || Number.isNaN(saleCloseAt.getTime()))
      throw new BadRequestException('Fecha u hora inválida');
    if (Date.now() > bingoAt.getTime() - 15 * 60 * 1000)
      throw new BadRequestException(
        'Solo se puede editar hasta 30 minutos antes del bingo',
      );
    if (saleCloseAt.getTime() > bingoAt.getTime())
      throw new BadRequestException(
        'El cierre de venta no puede ser posterior al bingo',
      );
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
