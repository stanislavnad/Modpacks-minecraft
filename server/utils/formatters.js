import net from 'node:net';
import path from 'node:path';

export function formatBytes(bytes) {
  const num = Number(bytes);
  if (!Number.isFinite(num) || num <= 0) {
    return 'Невідомо';
  }
  if (num < 1024 * 1024) {
    return `${Math.max(1, Math.round(num / 1024))} KB`;
  }
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatRelativeDate(isoString) {
  if (!isoString) {
    return 'сьогодні';
  }

  const date = new Date(isoString);
  const timestamp = date.getTime();
  if (Number.isNaN(timestamp)) {
    return 'сьогодні';
  }

  const diffMs = Math.max(0, Date.now() - timestamp);
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) {
    return 'щойно';
  }
  if (diffMins < 60) {
    return `${diffMins} хв тому`;
  }

  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) {
    return `${diffHours} год тому`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) {
    return 'вчора';
  }
  if (diffDays < 7) {
    const unit = diffDays <= 4 ? 'дні' : 'днів';
    return `${diffDays} ${unit} тому`;
  }

  return date.toLocaleDateString('uk-UA');
}

function isPrivateIpv4(ip) {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

function isPrivateIpv6(ip) {
  const normalized = ip.toLowerCase();
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('::ffff:')) {
    const mapped = normalized.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateIpv4(mapped);
    }
  }
  if (
    normalized.startsWith('fe80:') ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd')
  ) {
    return true;
  }
  return false;
}

export function isSafeExternalUrl(urlString) {
  if (typeof urlString !== 'string' || !urlString.trim()) {
    return false;
  }

  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }

    const rawHost = parsed.hostname.toLowerCase();
    const host =
      rawHost.startsWith('[') && rawHost.endsWith(']')
        ? rawHost.slice(1, -1)
        : rawHost;

    if (
      !host ||
      host === 'localhost' ||
      host.endsWith('.localhost') ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return false;
    }

    const ipVersion = net.isIP(host);
    if (ipVersion === 4) {
      return !isPrivateIpv4(host);
    }
    if (ipVersion === 6) {
      return !isPrivateIpv6(host);
    }

    return true;
  } catch {
    return false;
  }
}

export function sanitizeZipEntryName(fileName, fallbackName = 'mod') {
  const normalized = String(fileName || '').replace(/\\/g, '/');
  const base = path.posix.basename(normalized);
  const withoutControl = Array.from(base)
    .map((ch) => (ch.charCodeAt(0) < 32 ? '_' : ch))
    .join('');

  let clean = withoutControl.replace(/[<>:"/\\|?*]/g, '_').trim();
  if (!clean || clean === '.' || clean === '..') {
    clean = sanitizeBaseFallback(fallbackName);
  }

  if (!clean.toLowerCase().endsWith('.jar')) {
    clean = `${clean}.jar`;
  }
  return clean;
}

function sanitizeBaseFallback(value) {
  const clean = String(value || 'mod')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || 'mod';
}
