import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { COOKIE_NAME, JWT_SECRET } from '../config.js';
import { requireAuth, sanitizeUser } from '../middleware/auth.js';
import { mutateUsers, readUsers } from '../utils/storage.js';

const router = Router();
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

function setAuthCookie(res, token, rememberMe) {
  const options = {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  };
  if (rememberMe) {
    options.maxAge = THIRTY_DAYS_MS;
  }
  res.cookie(COOKIE_NAME, token, options);
}

router.post('/register', async (req, res, next) => {
  try {
    const username = String(req.body?.username || '').trim();
    const email = String(req.body?.email || '')
      .trim()
      .toLowerCase();
    const password = String(req.body?.password || '');

    if (username.length < 3) {
      return res.status(400).json({
        message: "Ім'я користувача має містити щонайменше 3 символи",
      });
    }
    if (!email || !email.includes('@')) {
      return res.status(400).json({
        message: 'Введіть коректну адресу Email',
      });
    }
    if (password.length < 6) {
      return res.status(400).json({
        message: 'Пароль має містити щонайменше 6 символів',
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const outcome = await mutateUsers(async (users) => {
      const exists = users.some((u) => u.email.toLowerCase() === email);
      if (exists) {
        return { nextItems: users, result: { conflict: true } };
      }

      const newUser = {
        id: `user-${crypto.randomUUID()}`,
        username,
        email,
        passwordHash,
        createdAt: new Date().toISOString(),
      };

      return {
        nextItems: [...users, newUser],
        result: { conflict: false, user: newUser },
      };
    });

    if (outcome.conflict) {
      return res.status(400).json({
        message: 'Користувач з таким email вже зареєстрований',
      });
    }

    const token = jwt.sign({ sub: outcome.user.id }, JWT_SECRET, {
      expiresIn: '30d',
    });
    setAuthCookie(res, token, true);

    return res.status(201).json({
      user: sanitizeUser(outcome.user),
      token,
      rememberMe: true,
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '')
      .trim()
      .toLowerCase();
    const password = String(req.body?.password || '');
    const rememberMe =
      req.body?.rememberMe === undefined ? true : Boolean(req.body.rememberMe);

    if (!email || !password) {
      return res.status(400).json({ message: 'Введіть email та пароль' });
    }

    const users = await readUsers();
    const found = users.find((u) => u.email.toLowerCase() === email);

    if (!found || !found.passwordHash) {
      return res.status(401).json({ message: 'Невірний email або пароль' });
    }

    const isMatch = await bcrypt.compare(password, found.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ message: 'Невірний email або пароль' });
    }

    const token = jwt.sign({ sub: found.id }, JWT_SECRET, {
      expiresIn: rememberMe ? '30d' : '24h',
    });
    setAuthCookie(res, token, rememberMe);

    return res.json({
      user: sanitizeUser(found),
      token,
      rememberMe,
    });
  } catch (err) {
    return next(err);
  }
});

router.get('/me', requireAuth, (req, res) => {
  return res.json({ user: req.user });
});

router.post('/logout', (req, res) => {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  });
  return res.json({ success: true });
});

export default router;
