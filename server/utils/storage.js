import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DATA_DIR = path.resolve(__dirname, '../data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const MODPACKS_FILE = path.join(DATA_DIR, 'modpacks.json');

const fileQueues = new Map();

function runInQueue(filePath, task) {
  const previous = fileQueues.get(filePath) || Promise.resolve();
  const next = previous.then(task, task);
  fileQueues.set(
    filePath,
    next.catch(() => {}),
  );
  return next;
}

async function ensureArrayFile(filePath) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    await fs.access(filePath);
  } catch {
    await fs.writeFile(filePath, '[]\n', 'utf8');
  }
}

async function readUnsafe(filePath) {
  await ensureArrayFile(filePath);
  const raw = await fs.readFile(filePath, 'utf8');
  if (!raw.trim()) {
    return [];
  }
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [];
}

async function writeUnsafe(filePath, items) {
  await ensureArrayFile(filePath);
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tempPath, `${JSON.stringify(items, null, 2)}\n`, 'utf8');
  await fs.rename(tempPath, filePath);
}

function readJsonArray(filePath) {
  return runInQueue(filePath, () => readUnsafe(filePath));
}

function writeJsonArray(filePath, items) {
  return runInQueue(filePath, () => writeUnsafe(filePath, items));
}

function mutateJsonArray(filePath, updater) {
  return runInQueue(filePath, async () => {
    const current = await readUnsafe(filePath);
    const { nextItems, result } = await updater(current);
    await writeUnsafe(filePath, nextItems);
    return result;
  });
}

export function readUsers() {
  return readJsonArray(USERS_FILE);
}

export function writeUsers(users) {
  return writeJsonArray(USERS_FILE, users);
}

export function mutateUsers(updater) {
  return mutateJsonArray(USERS_FILE, updater);
}

export function readModpacks() {
  return readJsonArray(MODPACKS_FILE);
}

export function writeModpacks(modpacks) {
  return writeJsonArray(MODPACKS_FILE, modpacks);
}

export function mutateModpacks(updater) {
  return mutateJsonArray(MODPACKS_FILE, updater);
}
