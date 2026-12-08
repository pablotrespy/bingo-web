export type AuthUserForRouting = {
  id?: string;
  roles?: Array<string | { code?: string }>;
  role?: string | { code?: string };
  organizationId?: string | null;
  salesPointId?: string | null;
  mustChangePassword?: boolean;
};

const normalizeRole = (role: string | { code?: string } | undefined) =>
  typeof role === "string" ? role : role?.code ?? "";

export const roleCodes = (user: AuthUserForRouting) => {
  const roles = Array.isArray(user.roles) ? user.roles : user.role ? [user.role] : [];
  return roles.map(normalizeRole).filter(Boolean);
};

export const isPlatformUser = (user: AuthUserForRouting) =>
  roleCodes(user).some((role) => ["INGENIERIA", "SUPER_ADMIN"].includes(role));

export const isSalesPointUser = (user: AuthUserForRouting) =>
  !isPlatformUser(user) && roleCodes(user).includes("VENTA_CAJA");

const salesPointPath = (user: AuthUserForRouting) => {
  if (!isSalesPointUser(user) || !user.organizationId || !user.salesPointId) return null;
  const organizationId = encodeURIComponent(user.organizationId);
  const salesPointId = encodeURIComponent(user.salesPointId);
  return `/organizations/${organizationId}/puntos-venta/${salesPointId}/ventas-caja`;
};

const organizationAdminPath = (user: AuthUserForRouting) => {
  if (!user.organizationId) return null;
  if (!roleCodes(user).some((role) => ["ORG_ADMIN", "OPERA_ADMIN", "LOCAL_ADMIN"].includes(role))) return null;
  return `/organizations/${encodeURIComponent(user.organizationId)}`;
};

/** Destino después de autenticar, respetando el cambio de contraseña obligatorio. */
export const landingPath = (user: AuthUserForRouting) => {
  if (user.mustChangePassword) return "/change-password";
  return salesPointPath(user) ?? organizationAdminPath(user) ?? "/dashboard";
};

/** Destino después de guardar una contraseña temporal. */
export const afterPasswordPath = (user: AuthUserForRouting) =>
  salesPointPath(user) ?? organizationAdminPath(user) ?? "/dashboard";
