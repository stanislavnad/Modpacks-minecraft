import { Router } from 'express';
import { requireAuth } from '../middleware/auth.js';
import {
  checkModsCompatibility,
  getMinecraftVersions,
  resolveModInput,
  searchMods,
} from '../services/modrinthService.js';

export const minecraftRouter = Router();
export const modsRouter = Router();

minecraftRouter.get('/versions', async (req, res, next) => {
  try {
    const versions = await getMinecraftVersions();
    return res.json({ versions });
  } catch (err) {
    return next(err);
  }
});

modsRouter.use(requireAuth);

modsRouter.get('/search', async (req, res, next) => {
  try {
    const q = String(req.query?.q || '').trim();
    const version = String(req.query?.version || '').trim();
    const loader = String(req.query?.loader || 'Fabric').trim();

    if (q.length < 2 || !version) {
      return res.json({ results: [] });
    }

    const results = await searchMods(q, version, loader);
    return res.json({ results });
  } catch (err) {
    return next(err);
  }
});

modsRouter.post('/resolve', async (req, res, next) => {
  try {
    const { projectId, input, version, loader, existingIds } = req.body || {};
    const resolved = await resolveModInput({
      projectId,
      input,
      version,
      loader,
      existingIds,
    });
    return res.json(resolved);
  } catch (err) {
    return next(err);
  }
});

modsRouter.post('/check-compatibility', async (req, res, next) => {
  try {
    const { mods, version, loader } = req.body || {};
    const result = await checkModsCompatibility(mods, version, loader);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});
