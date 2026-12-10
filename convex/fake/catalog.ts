/**
 * The simulated Hetzner's catalog: the real Hetzner catalog `catalogFleet`
 * synced (its three locations only), so a simulated server records a real
 * Hetzner price at creation; or, until the first sync (or with no Hetzner
 * token), a fixed three-type stand-in.
 */
import type { CatalogTypeInfo } from "@sayedhfatimi/convex-fleet";
import type { QueryCtx } from "../_generated/server";
import { catalogFleet } from "../catalog";
import { TYPE } from "../constants";
import { LOCATIONS } from "./hetzner";

const CODES = LOCATIONS.map((l) => l.name);

type FakeType = {
  name: string;
  cores: number;
  memoryGb: number;
  disk: number;
  arch: "x86" | "arm";
  category: string;
  locations: {
    code: string;
    available: boolean;
    hourly: string;
    monthly: string;
    hourlyGross: string;
    monthlyGross: string;
  }[];
};

const standIn = (
  name: string,
  cores: number,
  memoryGb: number,
  disk: number,
  arch: "x86" | "arm",
  hourly: string,
  monthly: string,
): FakeType => ({
  name,
  cores,
  memoryGb,
  disk,
  arch,
  category: "Shared vCPU",
  locations: CODES.map((code) => ({
    code,
    available: true,
    hourly,
    monthly,
    hourlyGross: hourly,
    monthlyGross: monthly,
  })),
});

/**
 * Stand-in figures, not Hetzner's prices: they are replaced by the real
 * catalog at the first sync with a Hetzner token.
 */
export const STAND_IN: FakeType[] = [
  standIn("cpx22", 2, 4, 80, "x86", "0.0100", "6.0000"),
  standIn("cx23", 2, 4, 40, "x86", "0.0060", "3.5000"),
  standIn("cax11", 2, 4, 40, "arm", "0.0070", "4.0000"),
];

function fromSynced(t: CatalogTypeInfo): FakeType | null {
  const locations = t.locations
    .filter((l) => CODES.includes(l.code))
    .map((l) => ({
      code: l.code,
      // Stock is the visitor's own switch, never the real provider's: a real
      // shortage must not break every visitor's demo.
      available: true,
      hourly: l.hourly ?? "0",
      monthly: l.monthly ?? "0",
      hourlyGross: l.gross?.hourly ?? l.hourly ?? "0",
      monthlyGross: l.gross?.monthly ?? l.monthly ?? "0",
    }));
  if (locations.length === 0) return null;
  return {
    name: t.type,
    cores: t.cpus,
    memoryGb: t.memoryMb / 1024,
    disk: t.diskGb ?? 0,
    arch: t.arch === "arm" ? "arm" : "x86",
    category: t.family ?? "Shared vCPU",
    locations,
  };
}

/** The types and currency the simulated Hetzner offers now. */
export async function fakeCatalog(
  ctx: QueryCtx,
): Promise<{ types: FakeType[]; currency: string }> {
  const synced = await catalogFleet.catalog(ctx, { account: "hetzner" });
  const types = synced.types
    .map(fromSynced)
    .filter((t): t is FakeType => t !== null);
  if (types.length === 0) return { types: STAND_IN, currency: "EUR" };
  // The demo's own type stays offered in all three locations: where the
  // synced catalog lacks it (withdrawn there, or deprecated), the stand-in
  // fills in.
  const standIn = STAND_IN.find((t) => t.name === TYPE) as FakeType;
  const own = types.find((t) => t.name === TYPE);
  if (own === undefined) {
    types.push(standIn);
  } else {
    for (const loc of standIn.locations) {
      if (!own.locations.some((l) => l.code === loc.code))
        own.locations.push(loc);
    }
  }
  return { types, currency: synced.types[0]?.currency ?? "EUR" };
}

/** A server type as Hetzner's `server_type` object. */
export function serverTypeJson(t: FakeType, id: number) {
  return {
    id,
    name: t.name,
    description: t.name.toUpperCase(),
    cores: t.cores,
    memory: t.memoryGb,
    disk: t.disk,
    deprecated: false,
    deprecation: null,
    prices: t.locations.map((l) => ({
      location: l.code,
      price_hourly: { net: l.hourly, gross: l.hourlyGross },
      price_monthly: { net: l.monthly, gross: l.monthlyGross },
    })),
    storage_type: "local",
    cpu_type: "shared",
    category: t.category,
    architecture: t.arch,
    locations: t.locations.map((l) => ({
      id: (LOCATIONS.find((x) => x.name === l.code)?.id ?? 0) as number,
      name: l.code,
      deprecation: null,
      available: l.available,
      recommended: l.available,
    })),
  };
}

/** Stock system images, as `GET /images?type=system` lists them. */
export const SYSTEM_IMAGES = [
  {
    id: 161547269,
    name: "ubuntu-24.04",
    arch: "x86",
    flavor: "ubuntu",
    version: "24.04",
  },
  {
    id: 161547270,
    name: "ubuntu-24.04",
    arch: "arm",
    flavor: "ubuntu",
    version: "24.04",
  },
  {
    id: 114690387,
    name: "debian-12",
    arch: "x86",
    flavor: "debian",
    version: "12",
  },
  {
    id: 114690389,
    name: "debian-12",
    arch: "arm",
    flavor: "debian",
    version: "12",
  },
].map((i) => ({
  id: i.id,
  type: "system",
  status: "available",
  name: i.name,
  description: i.name,
  image_size: null,
  disk_size: 5,
  created: "2024-04-25T00:00:00Z",
  created_from: null,
  bound_to: null,
  os_flavor: i.flavor,
  os_version: i.version,
  rapid_deploy: true,
  protection: { delete: false },
  deprecation: null,
  deleted: null,
  labels: {},
  architecture: i.arch,
}));
