import cookieParser from 'cookie-parser';
import express from 'express';
import { PORT } from './config.js';
import authRouter from './routes/auth.js';
import modpacksRouter from './routes/modpacks.js';
import { minecraftRouter, modsRouter } from './routes/mods.js';

const app = express();

app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());

app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

app.use('/api/auth', authRouter);
app.use('/api/minecraft', minecraftRouter);
app.use('/api/mods', modsRouter);
app.use('/api/modpacks', modpacksRouter);

app.use('/api', (req, res) => {
  res.status(404).json({
    message: `Маршрут ${req.method} ${req.originalUrl} не знайдено`,
  });
});

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = Number(err?.status) || 500;
  const message =
    status >= 500 && !err?.status
      ? 'Внутрішня помилка сервера'
      : err?.message || 'Помилка запиту';

  if (status >= 500) {
    console.error('[Server Error]', err);
  }

  res.status(status).json({ message });
});

app.listen(PORT, () => {
  console.log(`API сервер запущено на http://localhost:${PORT}`);
});
