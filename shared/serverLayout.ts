/** B1, looking north from Operations. X increases to the right.
 * A/B numbers are persistent equipment tags, independent of position. */
export const HALL_HEIGHT = 3.95;
export const REAR = { z: -6.52, depth: 1.64, height: 3.22, frame: 2.08, utility: 1.13 };
export const MIDDLE = { z: -1.12, depth: 1.44, height: 2.23, width: 1.82, aisle: 2.68 };
export const FRONT = { z: 3.94, depth: 1.32, width: 2.39, aisle: 2.36, chairZ: 4.99 };

function rear(zone: "core" | "power" | "cooling", slot: number) {
  const width = zone === "core" ? REAR.frame : REAR.utility;
  const x = zone === "core" ? (slot - 2.5) * width
    : (zone === "power" ? -1 : 1) * (3 * REAR.frame + (slot + 0.5) * width);
  return { zone, x, z: REAR.z, width, depth: REAR.depth, height: REAR.height,
    approachX: x, approachZ: REAR.z + REAR.depth / 2 + 0.78 };
}

function middle(zone: "storage" | "system", slot: number) {
  const { z, width, depth, height, aisle } = MIDDLE;
  const x = (zone === "storage" ? -1 : 1) * (aisle / 2 + (slot + 0.5) * width);
  return { zone, x, z, width, depth, height, approachX: x, approachZ: z + depth / 2 + 0.8 };
}

export const POWER_PANEL = rear("power", 0);
export const DISK_ARRAY = middle("storage", 0);
export const AUXILIARIES = [
  { ...rear("power", 1), id: "backup-power", label: "UPS", name: "Battery", kind: "battery" },
  { ...rear("cooling", 0), id: "cooling-south", label: "C01", name: "Cooling 1", kind: "fan" },
  { ...rear("cooling", 1), id: "cooling-north", label: "C02", name: "Cooling 2", kind: "fan" },
  { ...POWER_PANEL, id: "breaker-panel", label: "P04", name: "Circuit 4", kind: "breaker" },
] as const;

const modules = [
  ["Processor", "compute", rear("core", 2)],
  ["Memory", "memory", rear("core", 1)],
  ["Channel A", "link", rear("core", 4)],
  ["Channel B", "link", rear("core", 5)],
  ["Disk array", "disk", DISK_ARRAY],
  ["Network", "link", middle("system", 1)],
  ["Tape drive", "tape", middle("storage", 3)],
  ["DOT/OS", "compute", rear("core", 3)],
  ["File catalog", "memory", middle("storage", 1)],
  ["Office data", "link", middle("system", 2)],
  ["Dispatch", "link", middle("system", 3)],
  ["Journal", "disk", middle("system", 0)],
  ["Job spooler", "compute", rear("core", 0)],
  ["Archive", "memory", middle("storage", 2)],
] as const;

export const SERVER_RACKS = modules.map(([name, kind, location], i) => ({
  id: "server-rack-" + Math.floor(i / 7) + "-" + i % 7,
  label: (i < 7 ? "A" : "B") + "0" + (i % 7 + 1), name, kind, ...location,
}));

// Interchangeable workstations. The address identifies the local desktop only.
export const OPERATIONS = Array.from({ length: 6 }, (_, i) => ({
  id: "server-console-" + (i + 1), address: "T0" + (i + 1),
  x: (i - 2.5) * FRONT.width + (i < 3 ? -1 : 1) * FRONT.aisle / 2,
  z: FRONT.chairZ + 0.97, radius: 1.17,
}));
export type OperatorDesk = typeof OPERATIONS[number];

export function nearOperations(x: number, z: number, tolerance = 0) {
  return OPERATIONS.some(d => Math.hypot(x - d.x, z - d.z) <= d.radius + tolerance);
}
