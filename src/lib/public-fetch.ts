// PostgREST limits a single response. Page ordered reads as seasons accumulate.
export async function fetchPublicRows<T>(url: string, headers: Record<string, string>): Promise<T[]> {
  const rows: T[] = [];
  const pageSize = 500;
  for (let offset = 0; ; offset += pageSize) {
    const separator = url.includes('?') ? '&' : '?';
    const response = await fetch(`${url}${separator}limit=${pageSize}&offset=${offset}`, { headers });
    if (!response.ok) throw new Error(`Public read failed with status ${response.status}`);
    const page = await response.json() as T[];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}
