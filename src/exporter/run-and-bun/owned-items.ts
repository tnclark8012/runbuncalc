import {toID} from '@smogon/calc';

/** Returns snapshot-owned item IDs, or null for a collection without a snapshot. */
export function snapshotOwnedItemIds(snapshot: unknown): Set<string> | null {
  if (snapshot === undefined) return null;
  if (!snapshot || typeof snapshot !== 'object' || !('player' in snapshot)) {
    throw new Error('Invalid snapshot item inventory.');
  }
  const player = snapshot.player;
  if (!player || typeof player !== 'object' || !('itemTotals' in player) || !Array.isArray(player.itemTotals)) {
    throw new Error('Invalid snapshot item inventory.');
  }
  const ids = new Set<string>();
  for (const entry of player.itemTotals) {
    if (!entry || typeof entry !== 'object' || !entry.item || typeof entry.item.name !== 'string'
      || !Number.isInteger(entry.total) || entry.total < 0) {
      throw new Error('Invalid snapshot item inventory.');
    }
    if (entry.total > 0) ids.add(toID(entry.item.name));
  }
  return ids;
}

export function snapshotOwnedItems(snapshot: unknown, availableItems: string[]): string[] | null {
  const ids = snapshotOwnedItemIds(snapshot);
  return ids ? availableItems.filter(item => ids.has(toID(item))) : null;
}
