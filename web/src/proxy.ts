import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const API_URL = process.env.API_URL ?? "http://localhost:3000";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESERVED_SEGMENTS = new Set(["new"]);
const CACHE_TTL_MS = 60_000;

type Organization = { id: string; publicCode: string; name: string };

type Registry = {
  byAlias: Map<string, Organization>;
  aliasById: Map<string, string>;
};

let cache: { fetchedAt: number; registry: Registry } | null = null;

const slugify = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const buildRegistry = (organizations: Organization[]): Registry => {
  const byAlias = new Map<string, Organization>();
  const aliasById = new Map<string, string>();
  const slugCount = new Map<string, number>();
  const baseSlug = (organization: Organization) =>
    slugify(organization.name) || String(organization.publicCode);

  for (const organization of organizations) {
    const slug = baseSlug(organization);
    slugCount.set(slug, (slugCount.get(slug) ?? 0) + 1);
  }

  for (const organization of organizations) {
    const slug = baseSlug(organization);
    const alias =
      (slugCount.get(slug) ?? 0) > 1
        ? `${organization.publicCode}-${slug}`
        : slug;

    aliasById.set(organization.id, alias);
    byAlias.set(alias, organization);
    byAlias.set(String(organization.publicCode), organization);
    byAlias.set(organization.id, organization);
  }

  return { byAlias, aliasById };
};

const loadRegistry = async () => {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) {
    return cache.registry;
  }

  try {
    const response = await fetch(`${API_URL}/public/organizations`, {
      cache: "no-store",
    });
    if (!response.ok) return cache?.registry ?? buildRegistry([]);
    const organizations = (await response.json()) as Organization[];
    if (Array.isArray(organizations)) {
      cache = { fetchedAt: Date.now(), registry: buildRegistry(organizations) };
    }
    return cache?.registry ?? buildRegistry([]);
  } catch {
    return cache?.registry ?? buildRegistry([]);
  }
};

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const match = pathname.match(/^\/organizations\/([^/]+)(\/.*)?$/);
  if (!match) return NextResponse.next();

  const segment = decodeURIComponent(match[1]);
  if (RESERVED_SEGMENTS.has(segment.toLowerCase())) return NextResponse.next();

  const registry = await loadRegistry();
  const organization =
    registry.byAlias.get(segment) ??
    registry.byAlias.get(segment.toLowerCase());
  if (!organization) return NextResponse.next();

  if (UUID_PATTERN.test(segment)) {
    const alias = registry.aliasById.get(organization.id);
    if (!alias) return NextResponse.next();
    const target = request.nextUrl.clone();
    target.pathname = `/organizations/${alias}${match[2] ?? ""}`;
    return NextResponse.redirect(target, 307);
  }

  if (segment === organization.id) return NextResponse.next();

  const target = request.nextUrl.clone();
  target.pathname = `/organizations/${organization.id}${match[2] ?? ""}`;
  return NextResponse.rewrite(target);
}

export const config = {
  matcher: ["/organizations/:path*"],
};
