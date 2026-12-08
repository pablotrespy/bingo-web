import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const RESERVED_SEGMENTS = new Set(["new"]);

// Alias históricos que todavía pueden estar en favoritos o enlaces copiados.
// Las organizaciones nuevas se usan directamente por UUID.
const LEGACY_ORGANIZATION_ALIASES: Record<string, string> = {
  "neptuno-games": "944f9875-57b4-4222-8d6f-154a057376fc",
  "000002": "944f9875-57b4-4222-8d6f-154a057376fc",
  "platinium-sas": "1a00b517-d53b-4b63-8ae0-9178acaec1b4",
  "000001": "1a00b517-d53b-4b63-8ae0-9178acaec1b4",
};

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const match = pathname.match(/^\/organizations\/([^/]+)(\/.*)?$/);
  if (!match) return NextResponse.next();

  let segment: string;
  try {
    segment = decodeURIComponent(match[1]);
  } catch {
    return NextResponse.next();
  }

  if (RESERVED_SEGMENTS.has(segment.toLowerCase())) return NextResponse.next();

  const organizationId =
    LEGACY_ORGANIZATION_ALIASES[segment] ??
    LEGACY_ORGANIZATION_ALIASES[segment.toLowerCase()];
  if (!organizationId) return NextResponse.next();

  const target = request.nextUrl.clone();
  target.pathname = `/organizations/${organizationId}${match[2] ?? ""}`;
  return NextResponse.redirect(target, 307);
}

export const config = {
  matcher: ["/organizations/:path*"],
};
