import { BadRequestException, Inject, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../db/db.module';

type RoomConfig = {
  autoStart: boolean;
  drawIntervalMinutes: number;
  saleCloseLeadMinutes: number;
  loadLeadMinutes: number;
  minScheduleLeadMinutes: number;
  maxQueueDelayMinutes: number;
  ballSeconds: number;
};

type RoomConfigInput = Partial<RoomConfig>;

const ROOM_FIELDS = `r.id, r.public_code AS "publicCode", r.organization_id AS "organizationId", r.local_id AS "localId", r.name, r.auto_start AS "autoStart", r.draw_interval_minutes AS "drawIntervalMinutes", r.sale_close_lead_minutes AS "saleCloseLeadMinutes", r.load_lead_minutes AS "loadLeadMinutes", r.min_schedule_lead_minutes AS "minScheduleLeadMinutes", r.max_queue_delay_minutes AS "maxQueueDelayMinutes", r.ball_seconds AS "ballSeconds"`;

@Injectable()
export class RoomsService implements OnModuleInit {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}
  private schemaReady = false;
  private schemaPromise: Promise<void> | null = null;

  async onModuleInit() {
    await this.prepare();
  }

  private async prepare() {
    if (this.schemaReady) return;
    if (this.schemaPromise) return this.schemaPromise;
    this.schemaPromise = this.prepareInternal().finally(() => {
      this.schemaPromise = null;
    });
    return this.schemaPromise;
  }

  private async prepareInternal() {
    await this.pool.query(`CREATE SEQUENCE IF NOT EXISTS room_public_code_seq START 1`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS rooms (id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT, local_id uuid NULL REFERENCES locals(id) ON DELETE RESTRICT, public_code char(6) UNIQUE NOT NULL, name text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`);
    await this.pool.query(`ALTER TABLE rooms ALTER COLUMN local_id DROP NOT NULL`);
    await this.pool.query(`ALTER TABLE rooms ADD COLUMN IF NOT EXISTS auto_start boolean NOT NULL DEFAULT false`);
    await this.pool.query(`ALTER TABLE rooms ADD COLUMN IF NOT EXISTS draw_interval_minutes integer NOT NULL DEFAULT 15`);
    await this.pool.query(`ALTER TABLE rooms ADD COLUMN IF NOT EXISTS sale_close_lead_minutes integer NOT NULL DEFAULT 3`);
    await this.pool.query(`ALTER TABLE rooms ADD COLUMN IF NOT EXISTS load_lead_minutes integer NOT NULL DEFAULT 2`);
    await this.pool.query(`ALTER TABLE rooms ADD COLUMN IF NOT EXISTS min_schedule_lead_minutes integer NOT NULL DEFAULT 0`);
    await this.pool.query(`ALTER TABLE rooms ADD COLUMN IF NOT EXISTS max_queue_delay_minutes integer NOT NULL DEFAULT 10`);
    await this.pool.query(`ALTER TABLE rooms ADD COLUMN IF NOT EXISTS ball_seconds integer NOT NULL DEFAULT 4`);
    await this.pool.query(`ALTER TABLE rooms ADD COLUMN IF NOT EXISTS config_updated_at timestamptz NULL`);
    // Las salas virtuales (sin local) nacen como canal automático. Solo se
    // aplica una vez, antes de que el operador toque la configuración.
    await this.pool.query(
      `UPDATE rooms SET auto_start=true WHERE local_id IS NULL AND auto_start=false AND config_updated_at IS NULL`,
    );
    this.schemaReady = true;
  }
  private integer(value: unknown, label: string, min: number, max: number) {
    const numeric = Number(value);
    if (!Number.isInteger(numeric) || numeric < min || numeric > max)
      throw new BadRequestException(`${label} debe ser un entero entre ${min} y ${max}`);
    return numeric;
  }
  private config(input: RoomConfigInput, current: RoomConfig): RoomConfig {
    const merged: RoomConfig = {
      autoStart: input.autoStart === undefined ? current.autoStart : Boolean(input.autoStart),
      drawIntervalMinutes:
        input.drawIntervalMinutes === undefined
          ? current.drawIntervalMinutes
          : this.integer(input.drawIntervalMinutes, 'La franja de jugadas', 1, 1440),
      saleCloseLeadMinutes:
        input.saleCloseLeadMinutes === undefined
          ? current.saleCloseLeadMinutes
          : this.integer(input.saleCloseLeadMinutes, 'El cierre de venta', 0, 1440),
      loadLeadMinutes:
        input.loadLeadMinutes === undefined
          ? current.loadLeadMinutes
          : this.integer(input.loadLeadMinutes, 'La carga en OBS', 0, 1440),
      minScheduleLeadMinutes:
        input.minScheduleLeadMinutes === undefined
          ? current.minScheduleLeadMinutes
          : this.integer(input.minScheduleLeadMinutes, 'La anticipación mínima', 0, 43200),
      maxQueueDelayMinutes:
        input.maxQueueDelayMinutes === undefined
          ? current.maxQueueDelayMinutes
          : this.integer(input.maxQueueDelayMinutes, 'El tope de retraso', 0, 240),
      ballSeconds:
        input.ballSeconds === undefined
          ? current.ballSeconds
          : this.integer(input.ballSeconds, 'Los segundos entre balotas', 1, 60),
    };
    if (merged.loadLeadMinutes > merged.saleCloseLeadMinutes)
      throw new BadRequestException(
        'La carga en OBS debe ocurrir después del cierre de venta (carga <= cierre)',
      );
    return merged;
  }
  async list(organizationId: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT ${ROOM_FIELDS}, l.name AS "localName" FROM rooms r LEFT JOIN locals l ON l.id=r.local_id WHERE r.organization_id=$1 ORDER BY r.public_code ASC`,
      [organizationId],
    );
    return result.rows;
  }
  async create(input: { organizationId?: string; localId?: string; name?: string } & RoomConfigInput) {
    if (!input.organizationId || !input.name?.trim())
      throw new BadRequestException('Organización y nombre de sala son obligatorios');
    await this.prepare();
    const config = this.config(input, {
      autoStart: !input.localId,
      drawIntervalMinutes: 15,
      saleCloseLeadMinutes: 3,
      loadLeadMinutes: 2,
      minScheduleLeadMinutes: 0,
      maxQueueDelayMinutes: 10,
      ballSeconds: 4,
    });
    const id = randomUUID();
    const result = await this.pool.query(
      `INSERT INTO rooms (id, organization_id, local_id, public_code, name, auto_start, draw_interval_minutes, sale_close_lead_minutes, load_lead_minutes, min_schedule_lead_minutes, max_queue_delay_minutes, ball_seconds) VALUES ($1,$2,$3,lpad(nextval('room_public_code_seq')::text,6,'0'),$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id, public_code AS "publicCode", organization_id AS "organizationId", local_id AS "localId", name, auto_start AS "autoStart", draw_interval_minutes AS "drawIntervalMinutes", sale_close_lead_minutes AS "saleCloseLeadMinutes", load_lead_minutes AS "loadLeadMinutes", min_schedule_lead_minutes AS "minScheduleLeadMinutes", max_queue_delay_minutes AS "maxQueueDelayMinutes", ball_seconds AS "ballSeconds"`,
      [
        id,
        input.organizationId,
        input.localId ?? null,
        input.name.trim(),
        config.autoStart,
        config.drawIntervalMinutes,
        config.saleCloseLeadMinutes,
        config.loadLeadMinutes,
        config.minScheduleLeadMinutes,
        config.maxQueueDelayMinutes,
        config.ballSeconds,
      ],
    );
    return result.rows[0];
  }
  async findOne(id: string) {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT ${ROOM_FIELDS}, l.name AS "localName" FROM rooms r LEFT JOIN locals l ON l.id=r.local_id WHERE r.id=$1`,
      [id],
    );
    if (!result.rowCount) throw new NotFoundException('Sala no encontrada');
    return result.rows[0];
  }
  async update(id: string, input: { localId?: string; name?: string } & RoomConfigInput) {
    const room = await this.findOne(id);
    if (!input.name?.trim()) throw new BadRequestException('El nombre de la sala es obligatorio');
    const localId = input.localId ?? room.localId ?? null;
    const config = this.config(input, {
      autoStart: Boolean(room.autoStart),
      drawIntervalMinutes: Number(room.drawIntervalMinutes),
      saleCloseLeadMinutes: Number(room.saleCloseLeadMinutes),
      loadLeadMinutes: Number(room.loadLeadMinutes),
      minScheduleLeadMinutes: Number(room.minScheduleLeadMinutes),
      maxQueueDelayMinutes: Number(room.maxQueueDelayMinutes),
      ballSeconds: Number(room.ballSeconds),
    });
    const result = await this.pool.query(
      `UPDATE rooms SET name=$1, local_id=$2, auto_start=$3, draw_interval_minutes=$4, sale_close_lead_minutes=$5, load_lead_minutes=$6, min_schedule_lead_minutes=$7, max_queue_delay_minutes=$8, ball_seconds=$9, config_updated_at=now(), updated_at=now() WHERE id=$10 RETURNING id, public_code AS "publicCode", organization_id AS "organizationId", local_id AS "localId", name, auto_start AS "autoStart", draw_interval_minutes AS "drawIntervalMinutes", sale_close_lead_minutes AS "saleCloseLeadMinutes", load_lead_minutes AS "loadLeadMinutes", min_schedule_lead_minutes AS "minScheduleLeadMinutes", max_queue_delay_minutes AS "maxQueueDelayMinutes", ball_seconds AS "ballSeconds"`,
      [
        input.name.trim(),
        localId,
        config.autoStart,
        config.drawIntervalMinutes,
        config.saleCloseLeadMinutes,
        config.loadLeadMinutes,
        config.minScheduleLeadMinutes,
        config.maxQueueDelayMinutes,
        config.ballSeconds,
        id,
      ],
    );
    return {
      ...result.rows[0],
      localName: localId
        ? (await this.pool.query(`SELECT name FROM locals WHERE id=$1`, [localId])).rows[0]?.name ?? null
        : null,
    };
  }
  async listEngineRooms() {
    await this.prepare();
    const result = await this.pool.query(
      `SELECT r.id, r.organization_id AS "organizationId", r.local_id AS "localId", r.name, r.auto_start AS "autoStart", r.draw_interval_minutes AS "drawIntervalMinutes", r.sale_close_lead_minutes AS "saleCloseLeadMinutes", r.load_lead_minutes AS "loadLeadMinutes", r.min_schedule_lead_minutes AS "minScheduleLeadMinutes", r.max_queue_delay_minutes AS "maxQueueDelayMinutes", r.ball_seconds AS "ballSeconds" FROM rooms r WHERE r.auto_start=true OR EXISTS (SELECT 1 FROM bingo_games g WHERE g.room_id=r.id AND g.driver='AUTO' AND g.loaded_at IS NOT NULL AND g.archived_at IS NULL) ORDER BY r.created_at ASC`,
    );
    return result.rows;
  }
  async remove(id: string) { await this.prepare(); const room = await this.findOne(id); const related = await this.pool.query(`SELECT table_schema, table_name FROM information_schema.columns WHERE column_name='room_id' AND table_schema='public' AND table_name <> 'rooms'`); for (const item of related.rows) { const table = `"${item.table_schema.replace(/"/g, '""')}"."${item.table_name.replace(/"/g, '""')}"`; const count = await this.pool.query(`SELECT COUNT(*)::int AS count FROM ${table} WHERE room_id=$1`, [id]); if (count.rows[0].count > 0) throw new BadRequestException('No se puede eliminar la sala porque tiene operaciones asociadas'); } await this.pool.query(`DELETE FROM rooms WHERE id=$1`, [id]); return { id: room.id, message: 'Sala eliminada correctamente' }; }
}


