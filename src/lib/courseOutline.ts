// Calculs du plan d'une formation (modules et leçons).

/** Rang à donner à un nouvel élément : après le dernier, même s'il y a des trous après des suppressions. */
export function nextOrder(orders: number[]): number {
  return orders.length ? Math.max(...orders) + 1 : 0;
}

/** Déplace un élément d'un rang et renvoie seulement les rangs à réécrire (aucun doublon ne subsiste). */
export function reorder<T extends { id: string }>(
  items: T[],
  id: string,
  delta: -1 | 1,
  orderOf: (item: T) => number,
): { id: string; order: number }[] {
  const from = items.findIndex((i) => i.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= items.length) return [];
  const next = items.slice();
  [next[from], next[to]] = [next[to], next[from]];
  return next
    .map((item, order) => ({ id: item.id, order, before: orderOf(item) }))
    .filter((x) => x.order !== x.before)
    .map(({ id: itemId, order }) => ({ id: itemId, order }));
}

export function formatMinutes(total: number): string {
  if (total < 60) return `${total} min`;
  const rest = total % 60;
  return rest ? `${Math.floor(total / 60)} h ${String(rest).padStart(2, "0")}` : `${Math.floor(total / 60)} h`;
}
