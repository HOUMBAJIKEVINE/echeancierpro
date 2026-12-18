import api, { listOf } from './client';

/**
 * Charge toutes les pages d'une liste DRF (pagination standard
 * `page` / `page_size=100`, plafonnée à 100 par le serveur).
 *
 * Utilisé par les dashboards qui agrègent un périmètre complet
 * (étudiants, inscriptions, échéanciers) sans tronquer les résultats.
 */
export async function fetchAllPages<T>(
  url: string,
  params: Record<string, string | number> = {},
): Promise<T[]> {
  const results: T[] = [];
  let page = 1;

  // Garde-fou : évite une boucle infinie si le serveur renvoyait `next`
  // indéfiniment (1000 pages × 100 = 100 000 lignes).
  while (page <= 1000) {
    const { data } = await api.get(url, {
      params: { ...params, page, page_size: 100 },
    });
    const chunk = listOf<T>(data);
    results.push(...chunk.results);
    if (!chunk.next || chunk.results.length === 0) break;
    page += 1;
  }

  return results;
}
