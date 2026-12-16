import path from 'node:path';
import { MODRINTH_API_URL, USER_AGENT } from '../config.js';
import {
  formatBytes,
  isSafeExternalUrl,
  sanitizeZipEntryName,
} from '../utils/formatters.js';

const FALLBACK_MC_VERSIONS = [
  '26.4',
  '26.3',
  '26.2',
  '26.1',
  '1.21.11',
  '1.21.10',
  '1.21.8',
  '1.21.5',
  '1.21.4',
  '1.21.3',
  '1.21.1',
  '1.21',
  '1.20.6',
  '1.20.4',
  '1.20.1',
  '1.19.4',
  '1.19.2',
  '1.18.2',
  '1.16.5',
  '1.12.2',
];

const ONE_HOUR_MS = 60 * 60 * 1000;
const TEN_MINUTES_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

let versionsCache = { data: null, expiresAt: 0 };
const projectCache = new Map();
const projectVersionsCache = new Map();

function createApiError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function setBoundedCache(map, key, data, ttlMs) {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) {
      map.delete(oldestKey);
    }
  }
  map.set(key, { data, expiresAt: Date.now() + ttlMs });
}

function getBoundedCache(map, key) {
  const entry = map.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    map.delete(key);
    return undefined;
  }
  return entry.data;
}

async function fetchExternalJson(url, extraHeaders = {}) {
  let response;
  try {
    response = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        ...extraHeaders,
      },
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw createApiError(
      'Не вдалося з’єднатися із зовнішнім сервісом модів',
      502,
    );
  }

  if (!response.ok) {
    const err = createApiError(
      `Зовнішній сервіс повернув помилку (${response.status})`,
      response.status,
    );
    throw err;
  }

  return response.json();
}

function pickPrimaryJarFile(versionObj) {
  const files = Array.isArray(versionObj?.files) ? versionObj.files : [];
  if (files.length === 0) return null;

  return (
    files.find(
      (f) => f.primary && f.filename?.toLowerCase().endsWith('.jar'),
    ) ||
    files.find((f) => f.filename?.toLowerCase().endsWith('.jar')) ||
    files.find((f) => f.primary) ||
    files[0]
  );
}

function buildModrinthItem(project, versionObj, file, extras = {}) {
  const projectId = project.id || project.project_id;
  return {
    id: `modrinth:${projectId}`,
    source: 'modrinth',
    projectId,
    slug: project.slug,
    title: project.title,
    iconUrl: project.icon_url || null,
    versionId: versionObj.id,
    versionNumber: versionObj.version_number || '',
    fileName: sanitizeZipEntryName(
      file.filename,
      project.slug || project.title,
    ),
    downloadUrl: file.url,
    fileSize: Number(file.size) || 0,
    compatible: true,
    incompatibilityReason: null,
    isDependency: Boolean(extras.isDependency),
    requiredBy: extras.requiredBy || null,
    sourceUrl: `https://modrinth.com/mod/${project.slug || projectId}`,
  };
}

async function getModrinthProject(idOrSlug) {
  const cacheKey = String(idOrSlug).toLowerCase();
  const cached = getBoundedCache(projectCache, cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const project = await fetchExternalJson(
    `${MODRINTH_API_URL}/project/${encodeURIComponent(idOrSlug)}`,
  );
  setBoundedCache(projectCache, cacheKey, project, TEN_MINUTES_MS);
  if (project.id) {
    setBoundedCache(
      projectCache,
      project.id.toLowerCase(),
      project,
      TEN_MINUTES_MS,
    );
  }
  if (project.slug) {
    setBoundedCache(
      projectCache,
      project.slug.toLowerCase(),
      project,
      TEN_MINUTES_MS,
    );
  }
  return project;
}

async function pickBestProjectVersion(projectId, gameVersion, loader) {
  const loaderLower = String(loader || 'Fabric').toLowerCase();
  const cacheKey = `${projectId}:${gameVersion}:${loaderLower}`;
  const cached = getBoundedCache(projectVersionsCache, cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const params = new URLSearchParams({
    loaders: JSON.stringify([loaderLower]),
    game_versions: JSON.stringify([gameVersion]),
    include_changelog: 'false',
  });

  const versions = await fetchExternalJson(
    `${MODRINTH_API_URL}/project/${encodeURIComponent(projectId)}/version?${params.toString()}`,
  );

  let selected = null;
  if (Array.isArray(versions)) {
    for (const versionObj of versions) {
      const file = pickPrimaryJarFile(versionObj);
      if (file?.url && isSafeExternalUrl(file.url)) {
        selected = { versionObj, file };
        break;
      }
    }
  }

  setBoundedCache(projectVersionsCache, cacheKey, selected, TEN_MINUTES_MS);
  return selected;
}

export async function getMinecraftVersions() {
  if (versionsCache.data && Date.now() < versionsCache.expiresAt) {
    return versionsCache.data;
  }

  try {
    const items = await fetchExternalJson(
      `${MODRINTH_API_URL}/tag/game_version`,
    );
    const releases = Array.isArray(items)
      ? items
          .filter((item) => item.version_type === 'release' && item.version)
          .map((item) => item.version)
      : [];

    if (releases.length > 0) {
      versionsCache = {
        data: releases,
        expiresAt: Date.now() + ONE_HOUR_MS,
      };
      return releases;
    }
  } catch {
    // Використовуємо резервний список, якщо Modrinth API тимчасово недоступний
  }

  return FALLBACK_MC_VERSIONS;
}

export async function searchMods(query, version, loader) {
  const q = String(query || '').trim();
  if (!q) {
    return [];
  }

  const loaderLower = String(loader || 'Fabric').toLowerCase();
  const facets = [
    ['project_type:mod'],
    [`versions:${version}`],
    [`categories:${loaderLower}`],
  ];

  const params = new URLSearchParams({
    query: q,
    limit: '10',
    facets: JSON.stringify(facets),
  });

  const data = await fetchExternalJson(
    `${MODRINTH_API_URL}/search?${params.toString()}`,
  );
  const hits = Array.isArray(data?.hits) ? data.hits : [];

  const enriched = await Promise.all(
    hits.map(async (hit) => {
      try {
        const verInfo = await pickBestProjectVersion(
          hit.project_id,
          version,
          loaderLower,
        );
        if (!verInfo) {
          return null;
        }
        const sizeBytes = Number(verInfo.file.size) || 0;
        return {
          projectId: hit.project_id,
          slug: hit.slug,
          title: hit.title,
          author: hit.author || '',
          description: hit.description || '',
          iconUrl: hit.icon_url || null,
          source: 'Modrinth',
          fileSize: sizeBytes,
          formattedSize: formatBytes(sizeBytes),
        };
      } catch {
        return null;
      }
    }),
  );

  return enriched.filter(Boolean).slice(0, 6);
}

async function resolveModrinthDependencies(
  rootVersionObj,
  rootProjectId,
  rootTitle,
  version,
  loader,
  existingIds = [],
) {
  const existingSet = new Set(
    (Array.isArray(existingIds) ? existingIds : []).map((id) =>
      String(id).replace(/^modrinth:/, ''),
    ),
  );
  const visited = new Set([rootProjectId]);
  const resolved = [];

  async function walk(versionObj, parentTitle, depth) {
    if (depth > 2) return;
    const deps = Array.isArray(versionObj?.dependencies)
      ? versionObj.dependencies
      : [];

    for (const dep of deps) {
      if (dep.dependency_type !== 'required') continue;

      let depProjectId = dep.project_id;
      if (!depProjectId && dep.version_id) {
        try {
          const ver = await fetchExternalJson(
            `${MODRINTH_API_URL}/version/${encodeURIComponent(dep.version_id)}`,
          );
          depProjectId = ver?.project_id;
        } catch {
          continue;
        }
      }

      if (
        !depProjectId ||
        visited.has(depProjectId) ||
        existingSet.has(depProjectId)
      ) {
        continue;
      }
      visited.add(depProjectId);

      try {
        const depProject = await getModrinthProject(depProjectId);
        const verInfo = await pickBestProjectVersion(
          depProject.id,
          version,
          loader,
        );
        if (!verInfo) continue;

        const depItem = buildModrinthItem(
          depProject,
          verInfo.versionObj,
          verInfo.file,
          { isDependency: true, requiredBy: parentTitle },
        );
        resolved.push(depItem);

        await walk(verInfo.versionObj, depProject.title, depth + 1);
      } catch {
        // Пропускаємо недоступну залежність без збою основного мода
      }
    }
  }

  await walk(rootVersionObj, rootTitle, 1);
  return resolved;
}

async function resolveModrinthByIdOrSlug(
  idOrSlug,
  version,
  loader,
  existingIds = [],
) {
  let project;
  try {
    project = await getModrinthProject(idOrSlug);
  } catch (err) {
    if (err.status === 404) {
      throw createApiError(`Мод «${idOrSlug}» не знайдено на Modrinth`, 404);
    }
    throw err;
  }

  const verInfo = await pickBestProjectVersion(project.id, version, loader);
  if (!verInfo) {
    throw createApiError(
      `Мод «${project.title}» не підтримує ${loader} ${version}`,
      400,
    );
  }

  const mod = buildModrinthItem(project, verInfo.versionObj, verInfo.file);
  const dependencies = await resolveModrinthDependencies(
    verInfo.versionObj,
    project.id,
    project.title,
    version,
    loader,
    existingIds,
  );

  return { mod, dependencies };
}

function parseFilenameFromContentDisposition(headerValue) {
  if (!headerValue) return null;
  const utf8Match = headerValue.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const simpleMatch = headerValue.match(/filename\s*=\s*"?([^";]+)"?/i);
  return simpleMatch?.[1]?.trim() || null;
}

async function probeExternalJar(urlString, source = 'url') {
  if (!isSafeExternalUrl(urlString)) {
    throw createApiError('Небезпечне або некоректне посилання на файл', 400);
  }

  let response = await fetch(urlString, {
    method: 'HEAD',
    headers: { 'User-Agent': USER_AGENT },
    redirect: 'follow',
    signal: AbortSignal.timeout(15000),
  });

  if (response.status === 405 || response.status === 501) {
    response = await fetch(urlString, {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Range: 'bytes=0-0',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(15000),
    });
    await response.body?.cancel().catch(() => {});
  }

  if (!response.ok) {
    throw createApiError(
      `Не вдалося отримати файл за посиланням (HTTP ${response.status})`,
      400,
    );
  }

  if (!isSafeExternalUrl(response.url || urlString)) {
    throw createApiError('Перенаправлення веде на недозволену адресу', 400);
  }

  const parsedFinalUrl = new URL(response.url || urlString);
  const urlPathName = decodeURIComponent(
    path.posix.basename(parsedFinalUrl.pathname),
  );
  const dispositionName = parseFilenameFromContentDisposition(
    response.headers.get('content-disposition'),
  );
  const rawFileName = dispositionName || urlPathName;

  if (!rawFileName.toLowerCase().endsWith('.jar')) {
    throw createApiError(
      'Посилання має вести на .jar файл мода, сторінку Modrinth або GitHub-реліз',
      400,
    );
  }

  const contentRange = response.headers.get('content-range');
  const rangeTotal = contentRange?.match(/\/(\d+)$/)?.[1];
  const contentLength = response.headers.get('content-length');
  const fileSize = Number(rangeTotal || contentLength) || 0;

  const cleanFileName = sanitizeZipEntryName(rawFileName);
  const readableTitle = cleanFileName
    .replace(/\.jar$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();

  return {
    id: `${source}:${urlString}`,
    source,
    projectId: null,
    slug: null,
    title: readableTitle || cleanFileName,
    iconUrl: null,
    versionId: null,
    versionNumber: '',
    fileName: cleanFileName,
    downloadUrl: urlString,
    fileSize,
    compatible: true,
    incompatibilityReason: null,
    isDependency: false,
    requiredBy: null,
    sourceUrl: urlString,
  };
}

function pickGithubJarAsset(assets) {
  if (!Array.isArray(assets)) return null;
  const jars = assets.filter(
    (a) =>
      a.name && a.name.toLowerCase().endsWith('.jar') && a.browser_download_url,
  );
  if (jars.length === 0) return null;

  const primary = jars.find((a) => {
    const lower = a.name.toLowerCase();
    return (
      !lower.includes('-sources.jar') &&
      !lower.includes('-javadoc.jar') &&
      !lower.includes('-dev.jar')
    );
  });

  return primary || jars[0];
}

async function resolveGithubUrl(parsedUrl, originalUrl) {
  const segments = parsedUrl.pathname.split('/').filter(Boolean);
  const lowerPath = parsedUrl.pathname.toLowerCase();

  if (
    lowerPath.endsWith('.jar') ||
    parsedUrl.hostname.toLowerCase().endsWith('githubusercontent.com')
  ) {
    return {
      mod: await probeExternalJar(originalUrl, 'github'),
      dependencies: [],
    };
  }

  if (segments.length < 2) {
    throw createApiError(
      'Вкажіть посилання на репозиторій або реліз GitHub',
      400,
    );
  }

  const owner = segments[0];
  const repo = segments[1].replace(/\.git$/i, '');
  const githubHeaders = { 'X-GitHub-Api-Version': '2022-11-28' };

  let release;
  const tagIdx = segments.indexOf('tag');
  if (tagIdx !== -1 && segments[tagIdx + 1]) {
    const tag = decodeURIComponent(segments[tagIdx + 1]);
    release = await fetchExternalJson(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/tags/${encodeURIComponent(tag)}`,
      githubHeaders,
    ).catch((err) => {
      if (err.status === 404) {
        throw createApiError(`Реліз «${tag}» на GitHub не знайдено`, 404);
      }
      throw err;
    });
  } else {
    try {
      release = await fetchExternalJson(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`,
        githubHeaders,
      );
    } catch (err) {
      if (err.status !== 404) throw err;
      const releases = await fetchExternalJson(
        `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases?per_page=5`,
        githubHeaders,
      ).catch(() => []);
      release = Array.isArray(releases)
        ? releases.find((item) => pickGithubJarAsset(item.assets))
        : null;
    }
  }

  const asset = pickGithubJarAsset(release?.assets);
  if (!asset) {
    throw createApiError(
      'У релізах GitHub-репозиторію не знайдено .jar файлу',
      400,
    );
  }

  const mod = {
    id: `github:${owner}/${repo}`,
    source: 'github',
    projectId: null,
    slug: repo,
    title: repo,
    iconUrl: null,
    versionId: null,
    versionNumber: release?.tag_name || '',
    fileName: sanitizeZipEntryName(asset.name, repo),
    downloadUrl: asset.browser_download_url,
    fileSize: Number(asset.size) || 0,
    compatible: true,
    incompatibilityReason: null,
    isDependency: false,
    requiredBy: null,
    sourceUrl: originalUrl,
  };

  return { mod, dependencies: [] };
}

async function resolveByUrl(rawUrl, version, loader, existingIds = []) {
  if (!isSafeExternalUrl(rawUrl)) {
    throw createApiError('Небезпечне або некоректне посилання', 400);
  }

  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();

  if (host === 'modrinth.com' || host === 'www.modrinth.com') {
    const match = parsed.pathname.match(
      /^\/(?:mods?|plugins?|datapacks?|projects?)\/([^/]+)/i,
    );
    if (!match?.[1]) {
      throw createApiError(
        'Не вдалося розпізнати мод у посиланні Modrinth',
        400,
      );
    }
    return resolveModrinthByIdOrSlug(
      decodeURIComponent(match[1]),
      version,
      loader,
      existingIds,
    );
  }

  if (host === 'cdn.modrinth.com') {
    const match = parsed.pathname.match(/^\/data\/([^/]+)\//i);
    if (match?.[1]) {
      return resolveModrinthByIdOrSlug(
        decodeURIComponent(match[1]),
        version,
        loader,
        existingIds,
      );
    }
  }

  if (
    host === 'github.com' ||
    host === 'www.github.com' ||
    host.endsWith('.githubusercontent.com')
  ) {
    return resolveGithubUrl(parsed, rawUrl);
  }

  return {
    mod: await probeExternalJar(rawUrl, 'url'),
    dependencies: [],
  };
}

export async function resolveModInput({
  projectId,
  input,
  version,
  loader,
  existingIds = [],
}) {
  if (!version || !loader) {
    throw createApiError('Оберіть версію Minecraft та модлоадер', 400);
  }

  if (projectId) {
    return resolveModrinthByIdOrSlug(projectId, version, loader, existingIds);
  }

  const trimmed = String(input || '').trim();
  if (!trimmed) {
    throw createApiError('Введіть назву або посилання на мод', 400);
  }

  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return resolveByUrl(trimmed, version, loader, existingIds);
  }

  const matched = await searchMods(trimmed, version, loader);
  if (matched.length > 0) {
    return resolveModrinthByIdOrSlug(
      matched[0].projectId,
      version,
      loader,
      existingIds,
    );
  }

  const params = new URLSearchParams({
    query: trimmed,
    limit: '1',
    facets: JSON.stringify([['project_type:mod']]),
  });
  const fallbackSearch = await fetchExternalJson(
    `${MODRINTH_API_URL}/search?${params.toString()}`,
  );
  const firstHit = fallbackSearch?.hits?.[0];

  if (firstHit) {
    throw createApiError(
      `Мод «${firstHit.title}» знайдено, але він не підтримує ${loader} ${version}`,
      400,
    );
  }

  throw createApiError(`Мод «${trimmed}» не знайдено на Modrinth`, 404);
}

export async function checkModsCompatibility(mods, version, loader) {
  const inputMods = Array.isArray(mods) ? mods : [];
  if (!version || !loader || inputMods.length === 0) {
    return { mods: inputMods, addedDependencies: [] };
  }

  const existingIds = new Set(inputMods.map((m) => m.id));
  const versionObjectsForDeps = [];

  const updatedMods = await Promise.all(
    inputMods.map(async (mod) => {
      if (mod.source !== 'modrinth' || !mod.projectId) {
        return {
          ...mod,
          compatible: true,
          incompatibilityReason: null,
        };
      }

      try {
        const verInfo = await pickBestProjectVersion(
          mod.projectId,
          version,
          loader,
        );
        if (!verInfo) {
          return {
            ...mod,
            compatible: false,
            incompatibilityReason: `Не підтримує ${loader} ${version}`,
          };
        }

        versionObjectsForDeps.push({
          versionObj: verInfo.versionObj,
          projectId: mod.projectId,
          title: mod.title,
        });

        return {
          ...mod,
          versionId: verInfo.versionObj.id,
          versionNumber: verInfo.versionObj.version_number || '',
          fileName: sanitizeZipEntryName(
            verInfo.file.filename,
            mod.slug || mod.title,
          ),
          downloadUrl: verInfo.file.url,
          fileSize: Number(verInfo.file.size) || 0,
          compatible: true,
          incompatibilityReason: null,
        };
      } catch {
        return {
          ...mod,
          compatible: false,
          incompatibilityReason: `Не вдалося перевірити сумісність з ${loader} ${version}`,
        };
      }
    }),
  );

  const addedDependencies = [];
  for (const item of versionObjectsForDeps) {
    const deps = await resolveModrinthDependencies(
      item.versionObj,
      item.projectId,
      item.title,
      version,
      loader,
      Array.from(existingIds),
    );
    for (const dep of deps) {
      if (!existingIds.has(dep.id)) {
        existingIds.add(dep.id);
        addedDependencies.push(dep);
      }
    }
  }

  return {
    mods: [...updatedMods, ...addedDependencies],
    addedDependencies,
  };
}
