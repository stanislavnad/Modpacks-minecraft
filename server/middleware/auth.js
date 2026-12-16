import jwt from 'jsonwebtoken';
import { COOKIE_NAME, JWT_SECRET } from '../config.js';
import { readUsers } from '../utils/storage.js';

export function extractAuthToken(req) {
  const cookieToken = req.cookies?.[COOKIE_NAME];
  if (cookieToken) {
    return cookieToken;
  }

  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }

  return null;
}

export function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    email: user.email,
  };
}

export async function requireAuth(req, res, next) {
  try {
    const token = extractAuthToken(req);
    if (!token) {
      return res.status(401).json({ message: 'Не авторизовано' });
    }

    const decoded = jwt.verify(token, JWT_SECRET);
    const users = await readUsers();
    const user = users.find((item) => item.id === decoded.sub);

    if (!user) {
      return res.status(401).json({ message: 'Не авторизовано' });
    }

    req.user = sanitizeUser(user);
    return next();
  } catch {
    return res.status(401).json({ message: 'Не авторизовано' });
  }
}
