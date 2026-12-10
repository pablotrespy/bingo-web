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
    const conflict = await this.pool.query(
      `SELECT id FROM bingo_games WHERE room_id=$1 AND bingo_at=$2 AND canceled=false LIMIT 1`,
      [roomId, input.bingoAt],
    );
    if (conflict.rowCount)
      throw new BadRequestException('Ya hay una jugada programada en esa hora para esta sala');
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
  async listWinnersReport(salesPointId: string | undefined, from: string, to: string, organizationId?: string) {
    if (!from || !to || (!salesPointId && !organizationId))
      throw new BadRequestException('Organización, punto de venta y fechas son obligatorios');
    await this.prepare();
    const result = await this.pool.query(
      `SELECT game_public_code AS "gamePublicCode",game_bingo_at AS "gameBingoAt",room_name AS "roomName",prize_type AS "prizeType",card_number AS "cardNumber",prize_share AS "prizeShare",prize_total AS "prizeTotal",customer_name AS "customerName",customer_document AS "customerDocument",customer_phone AS "customerPhone",sales_point_id AS "salesPointId",sales_point_name AS "salesPointName" FROM bingo_winners WHERE ($1::uuid IS NULL OR sales_point_id=$1::uuid) AND game_bingo_at >= $2::date AND game_bingo_at < ($3::date + interval '1 day') AND ($4::uuid IS NULL OR organization_id=$4::uuid) ORDER BY game_bingo_at DESC, CASE WHEN prize_type='line' THEN 0 ELSE 1 END, card_number ASC`,
      [salesPointId || null, from, to, organizationId ?? null],
    );
    return result.rows;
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
  async activeLocalDraw(localId: string) {
    await this.prepare();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(localId)) return null;
    const result = await this.pool.query(
      `SELECT g.id,g.room_id AS "roomId",g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.line_percent AS "linePercent",g.bingo_percent AS "bingoPercent",g.bingo_at AS "bingoAt",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.cards_sold AS "cardsSold",r.name AS "roomName",d.started,d.finished,d.current,d.called_numbers AS "calledNumbers",d.line_bp AS "lineBp",d.line_bc AS "lineBc",d.bingo_bp AS "bingoBp",d.bingo_bc AS "bingoBc",d.updated_at AS "updatedAt" FROM bingo_games g JOIN rooms r ON r.id=g.room_id LEFT JOIN bingo_draws d ON d.game_id=g.id WHERE r.local_id=$1 AND COALESCE(d.finished,false)=false AND (COALESCE(d.started,false)=true OR d.updated_at IS NOT NULL) ORDER BY d.updated_at DESC NULLS LAST,d.started DESC NULLS LAST,g.bingo_at ASC LIMIT 1`,
      [localId],
    );
    return result.rows[0] ?? null;
  }
  async localLastFinishedDraw(localId: string) {
    await this.prepare();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(localId)) return null;
    const result = await this.pool.query(
      `SELECT g.id,g.room_id AS "roomId",g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.line_percent AS "linePercent",g.bingo_percent AS "bingoPercent",g.bingo_at AS "bingoAt",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.cards_sold AS "cardsSold",r.name AS "roomName",d.started,d.finished,d.current,d.called_numbers AS "calledNumbers",d.line_bp AS "lineBp",d.line_bc AS "lineBc",d.bingo_bp AS "bingoBp",d.bingo_bc AS "bingoBc",d.updated_at AS "updatedAt" FROM bingo_games g JOIN rooms r ON r.id=g.room_id JOIN bingo_draws d ON d.game_id=g.id WHERE r.local_id=$1 AND COALESCE(d.finished,false)=true AND d.updated_at > now() - interval '30 minutes' ORDER BY d.updated_at DESC LIMIT 1`,
      [localId],
    );
    return result.rows[0] ?? null;
  }
  async activeRoomDraw(roomId: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT g.id,g.room_id AS "roomId",g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.line_percent AS "linePercent",g.bingo_percent AS "bingoPercent",g.bingo_at AS "bingoAt",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.cards_sold AS "cardsSold",r.name AS "roomName",d.started,d.finished,d.current,d.called_numbers AS "calledNumbers",d.line_bp AS "lineBp",d.line_bc AS "lineBc",d.bingo_bp AS "bingoBp",d.bingo_bc AS "bingoBc",d.updated_at AS "updatedAt" FROM bingo_games g JOIN rooms r ON r.id=g.room_id LEFT JOIN bingo_draws d ON d.game_id=g.id WHERE r.id=$1 AND COALESCE(d.finished,false)=false AND (COALESCE(d.started,false)=true OR d.updated_at IS NOT NULL) ORDER BY d.updated_at DESC NULLS LAST,d.started DESC NULLS LAST,g.bingo_at ASC LIMIT 1`,
      [roomId],
    );
    return result.rows[0] ?? null;
  }
  async roomLastFinishedDraw(roomId: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT g.id,g.room_id AS "roomId",g.public_code AS "publicCode",g.name,g.bingo_type AS "bingoType",g.card_value AS "cardValue",g.total_prize AS "totalPrize",g.line_prize AS "linePrize",g.bingo_prize AS "bingoPrize",g.line_percent AS "linePercent",g.bingo_percent AS "bingoPercent",g.bingo_at AS "bingoAt",g.sale_open_at AS "saleOpenAt",g.sale_close_at AS "saleCloseAt",g.cards_sold AS "cardsSold",r.name AS "roomName",d.started,d.finished,d.current,d.called_numbers AS "calledNumbers",d.line_bp AS "lineBp",d.line_bc AS "lineBc",d.bingo_bp AS "bingoBp",d.bingo_bc AS "bingoBc",d.updated_at AS "updatedAt" FROM bingo_games g JOIN rooms r ON r.id=g.room_id JOIN bingo_draws d ON d.game_id=g.id WHERE r.id=$1 AND COALESCE(d.finished,false)=true AND d.updated_at > now() - interval '30 minutes' ORDER BY d.updated_at DESC LIMIT 1`,
      [roomId],
    );
    return result.rows[0] ?? null;
  }
  async selectLocalDraw(localId: string, gameId?: string) {
    await this.prepare();
    if (!gameId) throw new BadRequestException('La jugada es obligatoria');
    const isVirtual = localId === 'virtual' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(localId);
    if (isVirtual) {
      const game = await this.pool.query(
        `SELECT g.id,r.id AS "roomId" FROM bingo_games g JOIN rooms r ON r.id=g.room_id WHERE g.id=$1 AND r.local_id IS NULL`,
        [gameId],
      );
      if (!game.rowCount) throw new BadRequestException('La jugada no pertenece a una sala virtual');
      await this.pool.query(
        `INSERT INTO bingo_draws (game_id,started,finished,current,called_numbers,updated_at) VALUES ($1,false,false,NULL,'[]'::jsonb,now()) ON CONFLICT (game_id) DO UPDATE SET finished=false,updated_at=now()`,
        [gameId],
      );
      return this.activeRoomDraw(String(game.rows[0].roomId));
    }
    const game = await this.pool.query(`SELECT g.id FROM bingo_games g JOIN rooms r ON r.id=g.room_id WHERE g.id=$1 AND r.local_id=$2`, [gameId, localId]);
    if (!game.rowCount) throw new BadRequestException('La jugada no pertenece a la sala');
    await this.pool.query(`INSERT INTO bingo_draws (game_id,started,finished,current,called_numbers,updated_at) VALUES ($1,false,false,NULL,'[]'::jsonb,now()) ON CONFLICT (game_id) DO UPDATE SET finished=false,updated_at=now()`, [gameId]);
    return this.activeLocalDraw(localId);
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
      `UPDATE bingo_games SET cards_sold=cards_sold+$1 WHERE id=$2 AND cards_sold+$1<=(SELECT count(*) FROM bingo_card_catalog) AND now()>=sale_open_at AND now()<sale_close_at AND (sale_modes->>$3)::boolean = true AND ($3 <> 'serie' OR cards_sold % 6 = 0) AND ($3 <> 'mediaSerie' OR (cards_sold % 6 = 0 AND $1 % 6 = 0) OR (cards_sold % 6 = 3 AND $1 % 6 = 3)) RETURNING cards_sold-$1+1 AS "rangeStart",cards_sold AS "rangeEnd",card_value AS "cardValue",total_prize AS "totalPrize",name`,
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
    const conflict = await this.pool.query(
      `SELECT id FROM bingo_games WHERE room_id=(SELECT room_id FROM bingo_games WHERE id=$1) AND bingo_at=$2::timestamptz AND canceled=false AND id<>$1 LIMIT 1`,
      [id, bingoAt.toISOString()],
    );
    if (conflict.rowCount)
      throw new BadRequestException('Ya hay una jugada programada en esa hora para esta sala');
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
