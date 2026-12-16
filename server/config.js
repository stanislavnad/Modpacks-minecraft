export const PORT = Number(process.env.PORT) || 3001;
export const JWT_SECRET =
  process.env.JWT_SECRET || 'modpacks-minecraft-jwt-secret-lab7';
export const COOKIE_NAME = 'modpacks_token';
export const MODRINTH_API_URL = 'https://api.modrinth.com/v2';
export const USER_AGENT = 'ModpacksMinecraft-Lab7/1.0 (contact@localhost)';
