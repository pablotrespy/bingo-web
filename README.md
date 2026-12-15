# Bingo Web

Plataforma de operación para bingo de 90 números, con API NestJS, frontend Next.js y PostgreSQL.

## Estructura

- `api/`: backend y servicios de juegos, ventas y premios.
- `web/`: frontend operativo.
- `docs/`: arquitectura del motor de jugadas y manual de operación.
- `docker-compose.yml`: PostgreSQL local.
- `backups/`: respaldos locales, excluidos del repositorio.

## Documentación

- [Arquitectura del motor automático de jugadas](docs/arquitectura-motor-jugadas.md)
- [Manual de operación](docs/manual-operacion.md)

## Desarrollo

```powershell
docker compose up -d
cd api; npm run start:dev
cd ../web; npm run dev
```

La base utiliza el catálogo validado de 24.000 cartones. Las variables locales se mantienen en archivos `.env` y no se versionan.
