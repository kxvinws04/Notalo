import 'dotenv/config';

function required(name) {
  const value = process.env[name];
  if (!value) {
    console.error(`Missing required environment variable: ${name} (see .env.example)`);
    process.exit(1);
  }
  return value;
}

export const config = {
  token: () => required('DISCORD_TOKEN'),
  clientId: () => required('DISCORD_CLIENT_ID'),
  guildId: process.env.DISCORD_GUILD_ID || null,
  // Public website where people log in with Discord and host their own bots
  site: {
    clientId: process.env.DISCORD_CLIENT_ID || null,
    clientSecret: process.env.DISCORD_CLIENT_SECRET || null,
    // Encrypts stored bot tokens. Changing it makes saved tokens unreadable.
    tokenSecret: process.env.TOKEN_SECRET || null,
    port: Number(process.env.SITE_PORT) || 8080,
    host: process.env.SITE_HOST || '127.0.0.1',
    // The address people open; the Discord redirect is PUBLIC_URL/auth/callback
    publicUrl: (process.env.PUBLIC_URL || `http://localhost:${Number(process.env.SITE_PORT) || 8080}`).replace(/\/+$/, ''),
    freeBotLimit: Number(process.env.FREE_BOT_LIMIT) || 2,
    dbPath: process.env.DATABASE_PATH || 'data/notalo.db',
    // Discord user IDs that may open /admin
    adminIds: (process.env.ADMIN_IDS || '').split(/[\s,]+/).filter((id) => /^\d{15,22}$/.test(id)),
    missing() {
      return [
        ['DISCORD_CLIENT_ID', this.clientId],
        ['DISCORD_CLIENT_SECRET', this.clientSecret],
        ['TOKEN_SECRET', this.tokenSecret],
      ].filter(([, v]) => !v).map(([k]) => k);
    },
  },
  // Only needed when YouTube blocks the server (common on datacenter IPs)
  youtube: {
    // The Cookie header of a logged-in YouTube session; use a spare Google account
    cookie: process.env.YOUTUBE_COOKIE || null,
    // HTTP(S) proxy for all YouTube requests, e.g. http://user:pass@host:port
    proxy: process.env.YOUTUBE_PROXY || null,
  },
  updates: {
    // GitHub repository whose releases are checked for updates
    repo: process.env.UPDATE_REPO || 'KxvinWS04/Notalo',
    // Only for a private repository: a read-only GitHub token, so its releases can be seen
    githubToken: process.env.UPDATE_GITHUB_TOKEN || null,
    // Watchtower's HTTP API, used by the Update button (see docker-compose.yml)
    watchtowerUrl: (process.env.WATCHTOWER_URL || '').replace(/\/+$/, '') || null,
    watchtowerToken: process.env.WATCHTOWER_TOKEN || null,
  },
};
