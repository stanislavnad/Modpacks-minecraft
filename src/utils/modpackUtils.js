/**
 * Витягує назву мода з введеного рядка або посилання (Modrinth, CurseForge, GitHub)
 */
export function parseModInput(rawInput) {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  try {
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const url = new URL(trimmed);
      const segments = url.pathname.split('/').filter(Boolean);
      const lastSegment = segments[segments.length - 1] || '';
      if (lastSegment) {
        return decodeURIComponent(lastSegment)
          .replace(/\.jar$|\.zip$/i, '')
          .replace(/[-_]+/g, ' ');
      }
    }
  } catch {
    // Якщо не валідний URL, повертаємо як звичайну назву
  }

  return trimmed;
}

/**
 * Розраховує приблизний розмір збірки на основі кількості модів
 */
export function calculateModpackSize(modsCount) {
  const count = Math.max(1, Number(modsCount) || 1);
  return `${count * 6} MB`;
}

/**
 * Форматує сумарний розмір доданих модів у читабельний вигляд
 */
export function formatModsTotalSize(mods) {
  if (!Array.isArray(mods) || mods.length === 0) {
    return '0 MB';
  }
  const totalBytes = mods.reduce(
    (sum, mod) => sum + (Number(mod?.fileSize) || 0),
    0,
  );
  if (totalBytes <= 0) {
    return 'Невідомо';
  }
  if (totalBytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(totalBytes / 1024))} KB`;
  }
  return `${(totalBytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Форматує розмір одного мода у байтах
 */
export function formatFileSize(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) {
    return '';
  }
  if (num < 1024 * 1024) {
    return `${Math.max(1, Math.round(num / 1024))} KB`;
  }
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}
