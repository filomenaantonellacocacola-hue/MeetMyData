// Nombres de archivo seguros a partir del nombre del dashboard. Puro.

/** "Mi Dashboard de Ventas ñandú" → "mi-dashboard-de-ventas-nandu". Vacío → "dashboard". */
export function slugify(name: string, fallback = 'dashboard', max = 60): string {
  const s = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
  return s || fallback;
}

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
};

export function extFromMime(mime: string): string {
  return MIME_EXT[mime.toLowerCase()] ?? 'png';
}

/** Quita rutas y caracteres no válidos en Windows; si queda vacío usa `image.<ext>`. */
export function safeFileName(fileName: string, mime: string): string {
  const base = (fileName || '').split(/[\\/]/).pop() ?? '';
  let clean = base.replace(/[:*?"<>|\u0000-\u001f]+/g, '_').trim().replace(/^\.+/, '');
  if (!clean) clean = `image.${extFromMime(mime)}`;
  if (!/\.[A-Za-z0-9]{2,5}$/.test(clean)) clean += `.${extFromMime(mime)}`;
  return clean;
}

/** Reserva un nombre único (sin distinguir mayúsculas): logo.jpg, logo-2.jpg, logo-3.jpg… */
export function uniqueName(name: string, used: Set<string>): string {
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  let candidate = name;
  let n = 1;
  while (used.has(candidate.toLowerCase())) {
    n += 1;
    candidate = `${stem}-${n}${ext}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}
