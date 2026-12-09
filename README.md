<div align="center">

# Notalo: Discord music bot

**A self-hosted Discord music bot for Spotify, YouTube and SoundCloud links, playlists and searches.**

Paste a Spotify, YouTube or SoundCloud link (a song, album or whole playlist), or just type a song name, and Notalo plays it in your voice channel.
Comes with a website where people host their own bots and control playback, plus an admin area to run it all.

[![CI](https://github.com/KxvinWS04/Notalo/actions/workflows/ci.yml/badge.svg)](https://github.com/KxvinWS04/Notalo/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/KxvinWS04/Notalo)](https://github.com/KxvinWS04/Notalo/releases)
[![Node.js](https://img.shields.io/badge/node-%E2%89%A522.23-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![discord.js](https://img.shields.io/badge/discord.js-v14-5865F2?logo=discord&logoColor=white)](https://discord.js.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![Notalo: a Discord music bot that plays Spotify, YouTube and SoundCloud](.github/assets/preview.png)

[Features](#features) · [Quick start](#quick-start) · [Docker](#docker) · [Configuration](#configuration) · [Admin area](#admin-area) · [Commands](#commands) · [Releases](#releases) · [Troubleshooting](#troubleshooting)

</div>

---

## Features

- **Spotify, YouTube and SoundCloud:** tracks, albums, playlists and plain-text search with autocomplete
- **Full queue control:** skip, go back, shuffle, remove, play next, volume and repeat modes
- **Auto DJ:** keeps the music going with songs that fit the session, shown in the queue ahead of time, without repeats or the same artist twice in a row
- **Web player:** see what's playing in every server and control it from the browser, including drag-and-drop queue reordering
- **Admin area:** edit every text of the start page with a live preview, set branding and SEO, post announcements, manage users and bots, and install updates with one click
- **Multi-bot hosting:** a public website where users log in with Discord and run their own Notalo bot with their own token
- **Simple setup:** a single Node.js process with SQLite built in, so there's no external database to run

> [!NOTE]
> Spotify doesn't allow bots to stream its audio. Notalo reads the track information from Spotify and plays the matching song from YouTube.

## Quick start

### Requirements

- [Node.js](https://nodejs.org) 22.23 or newer
- [FFmpeg](https://ffmpeg.org) on your `PATH` (`brew install ffmpeg` on macOS, `sudo apt install ffmpeg` on Debian/Ubuntu)
- A Discord application from the [Developer Portal](https://discord.com/developers/applications)

### 1. Create the Discord bot

1. In the [Developer Portal](https://discord.com/developers/applications), click **New Application**.
2. Open **Bot** and click **Reset Token** to get the bot token. No privileged intents are needed.
3. Open **OAuth2 → URL Generator**, select the `bot` and `applications.commands` scopes, and the permissions **Connect**, **Speak**, **Send Messages** and **Embed Links**.
4. Open the generated URL to invite the bot to your server.

### 2. Install and run

```bash
git clone https://github.com/KxvinWS04/Notalo.git
cd Notalo
npm install
cp .env.example .env
```

Fill in `DISCORD_TOKEN` and `DISCORD_CLIENT_ID` (the Application ID) in `.env`, then register the slash commands and start the bot:

```bash
npm run deploy
npm start
```

`npm start` builds the website (`npm run build`) before it starts.

> [!TIP]
> Set `DISCORD_GUILD_ID` to your server's ID while testing. Commands then show up instantly instead of after up to an hour.

## Docker

The image includes Node.js and FFmpeg, so you only need [Docker](https://docs.docker.com/get-docker/).

```bash
git clone https://github.com/KxvinWS04/Notalo.git
cd Notalo
cp .env.example .env
```

Fill in `.env` as described in [Configuration](#configuration). For one-click updates, also set `WATCHTOWER_TOKEN`:

```bash
openssl rand -hex 32
```

Then start it. This downloads the newest release from the GitHub Container Registry:

```bash
docker compose up -d
```

To run your own changes instead, build the image from this folder with `docker build -t ghcr.io/kxvinws04/notalo:latest .` and then run `docker compose up -d`. One-click updates only work with images pulled from GHCR: Watchtower leaves a locally built image alone, so **Update now** then reports that it found no newer image.

Register the slash commands of the main bot once, and again after updates that change commands:

```bash
docker compose run --rm notalo npm run deploy
```

| Task | Command |
| --- | --- |
| Show logs | `docker compose logs -f` |
| Stop | `docker compose down` |
| Update | **Update now** in the admin area, or `docker compose pull && docker compose up -d` |

Compose also starts [Watchtower](https://github.com/nicholas-fedor/watchtower) (a maintained fork; the original containrrr/watchtower was archived in 2025 and fails on Docker 29). It does nothing on its own: it only installs a new release when an admin clicks **Update now**, and only for the Notalo container. It needs access to the Docker socket for that. If you'd rather update by hand, delete the `watchtower` service from `docker-compose.yml`.

The database is kept in the `notalo-data` volume, so it survives restarts and updates. To move an existing database from `data/` into it, stop every running Notalo first, then:

```bash
docker compose run --rm -v "$PWD/data:/import:ro" notalo cp /import/notalo.db /app/data/notalo.db
```

> [!NOTE]
> The website is only reachable from this computer by default. Set `BIND_ADDRESS=0.0.0.0` in `.env` to open them to your network, and put HTTPS in front of them (for example a reverse proxy).

## Configuration

All settings live in `.env`. See [`.env.example`](.env.example) for the full list with defaults.

| Variable | Required | Description |
| --- | --- | --- |
| `DISCORD_TOKEN` | yes | Bot token |
| `DISCORD_CLIENT_ID` | yes | Application ID |
| `DISCORD_GUILD_ID` | | Register commands in one server only (for development) |
| `DISCORD_CLIENT_SECRET` | website | OAuth2 client secret for Discord login |
| `TOKEN_SECRET` | website | Key that encrypts saved bot tokens |
| `PUBLIC_URL` | website | Address people open, default `http://localhost:8080` |
| `SITE_PORT` / `SITE_HOST` | | Website address, default `127.0.0.1:8080` |
| `ADMIN_IDS` | website | Discord user IDs (comma-separated) that can open `/admin` |
| `FREE_BOT_LIMIT` | | Bots each user may host, default `2` (can be changed in the admin area) |
| `DATABASE_PATH` | | SQLite file, default `data/notalo.db` |
| `BIND_ADDRESS` | | Docker only: address the ports are published on, default `127.0.0.1` |
| `WATCHTOWER_TOKEN` | | Docker only: shared secret for one-click updates |
| `WATCHTOWER_URL` | | Where Watchtower listens, set by `docker-compose.yml` |
| `UPDATE_REPO` | | GitHub repository checked for new releases, default `KxvinWS04/Notalo` |
| `UPDATE_GITHUB_TOKEN` | | Private repository only: read-only token for the release check |
| `YOUTUBE_COOKIE` | | Only if YouTube blocks the server: Cookie header of a logged-in YouTube session |
| `YOUTUBE_PROXY` | | Only if YouTube blocks the server: proxy for YouTube requests, `http://user:pass@host:port` |
| `GHCR_USER` / `GHCR_TOKEN` | | Docker only, private image only: lets Watchtower download the image |

### Public website

The website lets anyone log in with Discord and host their own music bots. Each user creates an application in the Developer Portal and pastes its bot token. Notalo checks that they own it, stores the token encrypted, registers the slash commands and keeps the bot online. Running bots start again when Notalo restarts.

1. In the Developer Portal, open your application → **OAuth2**. Copy the **Client Secret** and add `PUBLIC_URL/auth/callback` (for example `http://localhost:8080/auth/callback`) under **Redirects**.
2. In `.env`, set `DISCORD_CLIENT_SECRET`, `PUBLIC_URL` and `TOKEN_SECRET`:
   ```bash
   openssl rand -hex 32
   ```
3. Run `npm start` and open <http://localhost:8080>.

> [!WARNING]
> Never change `TOKEN_SECRET` after bots have been saved. Their tokens can't be decrypted anymore.

For a public deployment, set `PUBLIC_URL` to your HTTPS address and `SITE_HOST=0.0.0.0` behind a reverse proxy. All hosted bots run in one process, so plan memory for the number of bots.

## Admin area

Put your Discord user ID in `ADMIN_IDS` (right-click your name in Discord → **Copy User ID**, with Developer Mode on), restart Notalo and open `/admin`. Admins also find the main bot in their dashboard, with the same player, sound and status settings as hosted bots.

| Page | What you can do |
| --- | --- |
| Overview | Users, bots online, songs playing, servers, memory, uptime and recent errors |
| Start page | Change every text, reorder and hide sections, edit lists like commands and questions, with a live preview on desktop and phone sizes |
| Branding & SEO | Site name, accent color, logo, favicon, custom CSS, page title, description and share image |
| Announcements | A banner on the start page and in every dashboard, closing sign-ups, maintenance mode and the free bot limit |
| Users | Search users, give someone their own bot limit, ban and unban (banning logs them out and stops their bots) |
| Bots | Start, stop and remove any hosted bot |
| Updates | See the newest release and its notes, and install it with **Update now** |

Texts can use `{limit}`, `{Limit}`, `{bots}` and `{name}`, plus `` `code` `` and `**bold**`. Changes are saved in the database and show up right away, without a rebuild.

## Releases

Versions follow [Semantic Versioning](https://semver.org) and are released automatically from [Conventional Commits](https://www.conventionalcommits.org):

1. Every push to `main` runs the tests and builds the image ([`ci.yml`](.github/workflows/ci.yml)).
2. [release-please](https://github.com/googleapis/release-please) keeps a release pull request open with the next version and the changelog: `fix:` raises the patch version, `feat:` the minor version, and `feat!:` or a `BREAKING CHANGE:` footer the major version.
3. Merging that pull request tags the version, pushes the image for `amd64` and `arm64` to `ghcr.io/kxvinws04/notalo` as `latest`, `1`, `1.2` and `1.2.3`, and only then publishes the GitHub release ([`release.yml`](.github/workflows/release.yml)). Until the image is ready the release stays a draft, which the admin area does not see.
4. The admin area notices the new release and offers **Update now**.

For one-click updates without extra tokens, make the repository and the image public (the image: open the package on GitHub → **Package settings** → **Change visibility**).

While the repository is private:

- Set `UPDATE_GITHUB_TOKEN` to a fine-grained token with read access to the repository's **Contents**, so the admin area can see releases.
- Set `GHCR_USER` and `GHCR_TOKEN` (a classic token with only `read:packages`) so Watchtower can download the image, and run `docker login ghcr.io` once on the server for `docker compose pull`.

```bash
npm run check   # syntax of every file
npm test        # unit tests
npm run build   # website
```

## Commands

| Command | Description |
| --- | --- |
| `/play <query> [next]` | Play a Spotify, YouTube or SoundCloud link or search. `next` puts it first in the queue. |
| `/skip` · `/previous` | Skip ahead or go back one track |
| `/pause` · `/resume` | Pause and resume playback |
| `/stop` | Stop, clear the queue and leave the channel |
| `/nowplaying` | Show the current track with a progress bar |
| `/queue [page]` | Show upcoming tracks |
| `/shuffle` · `/clear` | Shuffle or clear upcoming tracks |
| `/remove <position>` | Remove one track from the queue |
| `/volume <0-100>` | Set the volume |
| `/loop <off\|track\|queue\|autoplay>` | Set the repeat mode. `autoplay` turns on Auto DJ. |
| `/autodj on [vibe]` · `/autodj off` | Turn Auto DJ on or off. With a vibe like `chill lofi`, it can start from silence. |

The bot leaves after 1 minute in an empty channel, or 2 minutes after the queue ends.

### Auto DJ

Turn it on with `/autodj on` or the ✦ button in the web player. Auto DJ:

- keeps two songs lined up in the queue (marked **Auto DJ**), so you can see, skip or remove them before they play
- picks from several recent songs, favouring the ones people added themselves
- skips repeats, mixes and very long or short videos, and avoids the same artist twice in a row
- lets songs people add always play before its own picks
- says why it picked a song ("because you played …") in the now-playing message

`/autodj off` turns it off and removes its upcoming picks.

## Troubleshooting

<details>
<summary><b>Commands don't appear</b></summary>

Global commands can take up to an hour to show up. Set `DISCORD_GUILD_ID` and run `npm run deploy` again.
</details>

<details>
<summary><b>Tracks are skipped with errors</b></summary>

YouTube sometimes rate-limits servers. Wait a while and try again.
</details>

<details>
<summary><b>No sound</b></summary>

Check that FFmpeg is installed (`ffmpeg -version`) and that the bot has the **Connect** and **Speak** permissions in the voice channel.
</details>

## Project structure

```
src/
├── index.js            Entry point
├── config.js           Reads settings from .env
├── deploy-commands.js  Registers slash commands
├── commands/           Slash commands
├── bots/               Runs and manages hosted bots
├── site/               Website server: login, API, admin API, site settings
├── web/                Website pages (Astro): start page, dashboard, admin area
├── autodj.js           Auto DJ
└── updates.js          Release check and one-click updates
```

## Contributing

Issues and pull requests are welcome. For larger changes, please open an issue first so we can talk about the approach.

## Disclaimer

Notalo is not affiliated with Discord, Spotify or YouTube. You're responsible for using it in line with their terms of service.

## License

[MIT](LICENSE) © 2026 Kevin Wurbs
