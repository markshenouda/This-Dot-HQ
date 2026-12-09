/** B1's walk-up reaction/memory game, built into the server-room floor. */
export const FIREWALL_FLOOR = {
  id: "firewall-floor",
  title: "Firewall Floor",
  sign: "FIREWALL FLOOR",
  x: 0.4,
  z: 4.65,
  columns: 5,
  rows: 6,
  tile: 0.54,
  gap: 0.035,
  roundSeconds: 60,
  shields: 3,
} as const;

export function firewallTilePosition(column: number, row: number): { x: number; z: number } {
  const width = FIREWALL_FLOOR.columns * FIREWALL_FLOOR.tile;
  const depth = FIREWALL_FLOOR.rows * FIREWALL_FLOOR.tile;
  return {
    x: (column + 0.5) * FIREWALL_FLOOR.tile - width / 2,
    z: depth / 2 - (row + 0.5) * FIREWALL_FLOOR.tile,
  };
}