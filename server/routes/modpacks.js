import crypto from 'node:crypto';
import { createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ZipArchive } from 'archiver';
import { Router } from 'express';
import { USER_AGENT } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import {
  formatBytes,
  formatRelativeDate,
  isSafeExternalUrl,
  sanitizeZipEntryName,
} from '../utils/formatters.js';
import { mutateModpacks, readModpacks } from '../utils/storage.js';

const router = Router();
const VALID_LOADERS = new Set(['Fabric', 'Forge', 'NeoForge', 'Quilt']);

router.use(requireAuth);

function serializeModpack(pack) {
  const mods = Array.isArray(pack.mods) ? pack.mods : [];
  const modsCount = mods.length;
  const sizeBytes = Number(pack.sizeBytes) || 0;

  return {
    id: pack.id,
    title: pack.title,
    version: pack.version,
    loader: pack.loader,
    mods,
    modsCount,
    sizeBytes,
    size: formatBytes(sizeBytes),
    updatedAt: formatRelativeDate(pack.updatedAtIso),
    updatedAtIso: pack.updatedAtIso,
  };
}

function validateAndSanitizeModpackPayload(body) {
  const title = String(body?.title || '').trim();
  const version = String(body?.version || '').trim();
  const loader = String(body?.loader || '').trim();
  const mods = Array.isArray(body?.mods) ? body.mods : [];

  if (!title) {
    return { error: 'Вкажіть назву збірки' };
  }
  if (!version) {
    return { error: 'Оберіть версію Minecraft' };
  }
  if (!VALID_LOADERS.has(loader)) {
    return { error: 'Оберіть коректний модлоадер' };
  }
  if (mods.length === 0) {
    return { error: 'Додайте щонайменше один мод у збірку' };
  }
  if (mods.some((m) => m?.compatible === false)) {
    return { error: 'Видаліть несумісні моди перед збереженням збірки' };
  }

  const sanitizedMods = [];
  for (const rawMod of mods) {
    if (
      !rawMod ||
      typeof rawMod !== 'object' ||
      !rawMod.title ||
      !isSafeExternalUrl(rawMod.downloadUrl)
    ) {
      return {
        error: 'Один із модів містить некоректне посилання для завантаження',
      };
    }

    const cleanFileName = sanitizeZipEntryName(
      rawMod.fileName,
      rawMod.slug || rawMod.title,
    );

    sanitizedMods.push({
      id: String(
        rawMod.id || `${rawMod.source || 'url'}:${rawMod.downloadUrl}`,
      ),
      source: String(rawMod.source || 'url'),
      projectId: rawMod.projectId ? String(rawMod.projectId) : null,
      slug: rawMod.slug ? String(rawMod.slug) : null,
      title: String(rawMod.title),
      iconUrl: rawMod.iconUrl ? String(rawMod.iconUrl) : null,
      versionId: rawMod.versionId ? String(rawMod.versionId) : null,
      versionNumber: String(rawMod.versionNumber || ''),
      fileName: cleanFileName,
      downloadUrl: String(rawMod.downloadUrl),
      fileSize: Math.max(0, Number(rawMod.fileSize) || 0),
      compatible: true,
      incompatibilityReason: null,
      isDependency: Boolean(rawMod.isDependency),
      requiredBy: rawMod.requiredBy ? String(rawMod.requiredBy) : null,
      sourceUrl: rawMod.sourceUrl
        ? String(rawMod.sourceUrl)
        : String(rawMod.downloadUrl),
    });
  }

  const sizeBytes = sanitizedMods.reduce((sum, mod) => sum + mod.fileSize, 0);

  return {
    data: {
      title,
      version,
      loader,
      mods: sanitizedMods,
      modsCount: sanitizedMods.length,
      sizeBytes,
    },
  };
}

function makeUniqueEntryName(desiredName, usedNames) {
  const clean = sanitizeZipEntryName(desiredName);
  if (!usedNames.has(clean.toLowerCase())) {
    usedNames.add(clean.toLowerCase());
    return clean;
  }

  const ext = path.posix.extname(clean) || '.jar';
  const base = clean.slice(0, -ext.length);
  let counter = 2;
  while (usedNames.has(`${base}-${counter}${ext}`.toLowerCase())) {
    counter += 1;
  }
  const unique = `${base}-${counter}${ext}`;
  usedNames.add(unique.toLowerCase());
  return unique;
}

async function downloadModJar(mod, entryName, tmpDir) {
  if (!isSafeExternalUrl(mod.downloadUrl)) {
    throw new Error(`Некоректне посилання для мода «${mod.title}»`);
  }

  const response = await fetch(mod.downloadUrl, {
    headers: { 'User-Agent': USER_AGENT },
    redirect: 'follow',
    signal: AbortSignal.timeout(45000),
  });

  if (!response.ok || !response.body) {
    throw new Error(
      `Не вдалося завантажити файл мода «${mod.title}» (HTTP ${response.status})`,
    );
  }

  if (!isSafeExternalUrl(response.url || mod.downloadUrl)) {
    throw new Error(`Недозволене перенаправлення для мода «${mod.title}»`);
  }

  const destPath = path.join(tmpDir, entryName);
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destPath));
  return { entryName, localPath: destPath };
}

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () =>
    next(),
  );
  await Promise.all(workers);
  return results;
}

router.get('/', async (req, res, next) => {
  try {
    const modpacks = await readModpacks();
    const userPacks = modpacks
      .filter((pack) => pack.userId === req.user.id)
      .sort((a, b) =>
        String(b.updatedAtIso || '').localeCompare(
          String(a.updatedAtIso || ''),
        ),
      )
      .map(serializeModpack);

    return res.json(userPacks);
  } catch (err) {
    return next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const modpacks = await readModpacks();
    const found = modpacks.find(
      (pack) => pack.id === req.params.id && pack.userId === req.user.id,
    );

    if (!found) {
      return res.status(404).json({ message: 'Збірку не знайдено' });
    }

    return res.json(serializeModpack(found));
  } catch (err) {
    return next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const validated = validateAndSanitizeModpackPayload(req.body);
    if (validated.error) {
      return res.status(400).json({ message: validated.error });
    }

    const nowIso = new Date().toISOString();
    const newPack = {
      id: `pack-${crypto.randomUUID().slice(0, 8)}`,
      userId: req.user.id,
      ...validated.data,
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };

    await mutateModpacks(async (modpacks) => ({
      nextItems: [newPack, ...modpacks],
      result: newPack,
    }));

    return res.status(201).json(serializeModpack(newPack));
  } catch (err) {
    return next(err);
  }
});

router.put('/:id', async (req, res, next) => {
  try {
    const validated = validateAndSanitizeModpackPayload(req.body);
    if (validated.error) {
      return res.status(400).json({ message: validated.error });
    }

    const updated = await mutateModpacks(async (modpacks) => {
      const index = modpacks.findIndex(
        (item) => item.id === req.params.id && item.userId === req.user.id,
      );
      if (index === -1) {
        return { nextItems: modpacks, result: null };
      }

      const existing = modpacks[index];
      const nextPack = {
        ...existing,
        ...validated.data,
        id: existing.id,
        userId: existing.userId,
        createdAtIso: existing.createdAtIso,
        updatedAtIso: new Date().toISOString(),
      };

      const nextList = [...modpacks];
      nextList[index] = nextPack;
      return { nextItems: nextList, result: nextPack };
    });

    if (!updated) {
      return res.status(404).json({ message: 'Збірку не знайдено' });
    }

    return res.json(serializeModpack(updated));
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const deleted = await mutateModpacks(async (modpacks) => {
      const exists = modpacks.some(
        (item) => item.id === req.params.id && item.userId === req.user.id,
      );
      if (!exists) {
        return { nextItems: modpacks, result: false };
      }
      const nextList = modpacks.filter(
        (item) => !(item.id === req.params.id && item.userId === req.user.id),
      );
      return { nextItems: nextList, result: true };
    });

    if (!deleted) {
      return res.status(404).json({ message: 'Збірку не знайдено' });
    }

    return res.json({ id: req.params.id, deleted: true });
  } catch (err) {
    return next(err);
  }
});

router.get('/:id/download', async (req, res, next) => {
  let tmpDir = null;
  let cleanupScheduled = false;

  const cleanupTmp = () => {
    if (tmpDir) {
      const dirToRemove = tmpDir;
      tmpDir = null;
      fs.rm(dirToRemove, { recursive: true, force: true }).catch(() => {});
    }
  };

  try {
    const modpacks = await readModpacks();
    const pack = modpacks.find(
      (item) => item.id === req.params.id && item.userId === req.user.id,
    );

    if (!pack) {
      return res.status(404).json({ message: 'Збірку не знайдено' });
    }

    const mods = Array.isArray(pack.mods) ? pack.mods : [];
    if (mods.length === 0) {
      return res
        .status(400)
        .json({ message: 'У збірці немає модів для архіву' });
    }

    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'modpack-'));

    const usedEntryNames = new Set();
    const downloadJobs = mods.map((mod) => ({
      mod,
      entryName: makeUniqueEntryName(
        mod.fileName || mod.slug || mod.title,
        usedEntryNames,
      ),
    }));

    let downloadedFiles;
    try {
      downloadedFiles = await runWithConcurrency(downloadJobs, 4, (job) =>
        downloadModJar(job.mod, job.entryName, tmpDir),
      );
    } catch (downloadErr) {
      cleanupTmp();
      return res.status(502).json({
        message:
          downloadErr instanceof Error
            ? downloadErr.message
            : 'Не вдалося завантажити файли модів',
      });
    }

    const asciiFallback =
      pack.title
        .replace(/[^a-zA-Z0-9._ -]/g, '_')
        .replace(/\s+/g, ' ')
        .trim() || 'modpack';
    const utf8FileName = `${pack.title.replace(/[<>:"/\\|?*]/g, '_').trim() || 'modpack'}.zip`;

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${asciiFallback}.zip"; filename*=UTF-8''${encodeURIComponent(utf8FileName)}`,
    );

    cleanupScheduled = true;
    res.on('close', cleanupTmp);
    res.on('finish', cleanupTmp);

    const archive = new ZipArchive({ zlib: { level: 6 } });

    archive.on('error', (err) => {
      cleanupTmp();
      if (!res.headersSent) {
        next(err);
      } else {
        res.destroy(err);
      }
    });

    archive.pipe(res);

    for (const file of downloadedFiles) {
      archive.file(file.localPath, {
        name: `mods/${file.entryName}`,
        store: true,
      });
    }

    const manifest = {
      name: pack.title,
      minecraftVersion: pack.version,
      loader: pack.loader,
      exportedAt: new Date().toISOString(),
      modsCount: mods.length,
      mods: mods.map((m, idx) => ({
        title: m.title,
        source: m.source,
        projectId: m.projectId || null,
        version: m.versionNumber || null,
        fileName: downloadedFiles[idx].entryName,
        sourceUrl: m.sourceUrl || m.downloadUrl,
        isDependency: Boolean(m.isDependency),
        requiredBy: m.requiredBy || null,
      })),
    };

    const modsLines = mods
      .map(
        (m, idx) =>
          `${idx + 1}. ${m.title}${m.versionNumber ? ` (${m.versionNumber})` : ''} — ${downloadedFiles[idx].entryName}${m.isDependency && m.requiredBy ? ` [залежність для ${m.requiredBy}]` : ''}`,
      )
      .join('\n');

    const readmeText = [
      `Збірка: ${pack.title}`,
      `Версія Minecraft: ${pack.version}`,
      `Модлоадер: ${pack.loader}`,
      `Кількість модів: ${mods.length}`,
      `Експортовано: ${new Date().toLocaleString('uk-UA')}`,
      '',
      'Як встановити:',
      `1. Встановіть Minecraft ${pack.version} із завантажувачем ${pack.loader}.`,
      '2. Скопіюйте папку "mods" з цього архіву в директорію вашого профілю гри.',
      '3. Запустіть гру!',
      '',
      'Список модів:',
      modsLines,
      '',
    ].join('\n');

    archive.append(JSON.stringify(manifest, null, 2), {
      name: 'modpack.json',
    });
    archive.append(readmeText, { name: 'README.txt' });

    await archive.finalize();
  } catch (err) {
    if (!cleanupScheduled) {
      cleanupTmp();
    }
    if (!res.headersSent) {
      return next(err);
    }
    return undefined;
  }
});

export default router;
