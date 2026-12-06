> **This is a personal fork, not the official Umami project.**  
> **这是个人 fork，不是 [Umami](https://github.com/umami-software/umami) 官方项目。**
>
> Source of the original work: [github.com/umami-software/umami](https://github.com/umami-software/umami)  
> Copyright (c) 2022 [Umami Software, Inc.](https://umami.is) — [MIT License](./LICENSE)

# Umami (personal fork)

This repository is a personal deployment of [Umami](https://umami.is), a privacy-first analytics platform. It tracks [upstream `master`](https://github.com/umami-software/umami) and adds a small set of local patches. It is **not affiliated with, endorsed by, or maintained by Umami Software, Inc.**

For the official project, docs, releases, and support, use:

- Code: [github.com/umami-software/umami](https://github.com/umami-software/umami)
- Docs: [umami.is/docs](https://umami.is/docs/)
- Demo: [cloud.umami.is](https://cloud.umami.is/share/LGazGOecbDtaIwDr/umami.is)

## Changes in this fork

These are the local additions on top of upstream. They are not part of official Umami.

- **Public article-views API** — `GET /api/public/article-views` for blog pageview counts. See [PUBLIC_ARTICLE_VIEWS.md](./PUBLIC_ARTICLE_VIEWS.md).
- **Trusted first-party proxy headers** — When `UMAMI_PROXY_SECRET` matches `x-umami-proxy-secret`, `/api/send` reads client IP and geolocation from `x-umami-proxy-ip`, `x-umami-proxy-country`, `x-umami-proxy-region`, and `x-umami-proxy-city` instead of overwritten second-hop proxy headers; requests carrying `x-umami-proxy-secret` with a missing or mismatched `UMAMI_PROXY_SECRET` fail closed with HTTP `403` (while ordinary direct requests without `x-umami-proxy-secret` remain compatible). `vercel.json` defaults `COLLECT_API_ENDPOINT=/e.json` at build time; see [FIRST_PARTY_PROXY_CONTRACT.md](./FIRST_PARTY_PROXY_CONTRACT.md).
- **CI** — Vercel deploy workflows and automatic upstream sync.

If you want stock Umami, clone and run the [official repository](https://github.com/umami-software/umami) instead. Official Docker images also do **not** include these patches.

## License

This project remains under the [MIT License](./LICENSE).

The original software is copyright Umami Software, Inc. and its [contributors](https://github.com/umami-software/umami/graphs/contributors). Modifications in this fork are copyright the fork author, as noted in `LICENSE`. Keeping this repository public does not change that: the MIT condition is to preserve the copyright notice and license text, which this tree does.

---

## Installing from source

### Requirements

- Node.js 20.19+ (22 LTS recommended)
- PostgreSQL 12.14+

### Get this fork and install packages

```bash
git clone https://github.com/gaezon/umami.git
cd umami
pnpm install
```

To work from official Umami instead:

```bash
git clone https://github.com/umami-software/umami.git
```

### Configure

Create an `.env` file:

```bash
DATABASE_URL=postgresql://username:mypassword@localhost:5432/mydb
APP_SECRET=random-string  # generate with: openssl rand -hex 32
```

`APP_SECRET` is required. The app no longer falls back to `DATABASE_URL`.

Optional: set `API_URL` to change the base URL used by internal UI API calls. Relative paths are served under `BASE_PATH`; absolute URLs are proxied through the local `/api` route. For example, `API_URL=/internal-api` or `API_URL=https://api.example.com/api`.

Optional: set `TWO_FACTOR_ENCRYPTION_KEY` to a 64-character hex string to enable two-factor authentication. Generate one with `openssl rand -hex 32`. Two-factor authentication is unavailable until this key is set.

MCP is disabled by default. Set `MCP_ENABLED=1` to enable the `/mcp` endpoint, then authenticate with an API key generated under Settings → API keys.

Fork-specific variables and contracts are documented in [PUBLIC_ARTICLE_VIEWS.md](./PUBLIC_ARTICLE_VIEWS.md) and [FIRST_PARTY_PROXY_CONTRACT.md](./FIRST_PARTY_PROXY_CONTRACT.md).

### Build and start

```bash
pnpm run build
pnpm run start
```

The first build creates database tables and a login user with username **admin** and password **umami**. The first sign-in requires changing that password. The app listens on `http://localhost:3000` by default.

To bind to the `HOSTNAME` and `PORT` set in your `.env` file, start with `pnpm run start:env` instead.

Official install documentation: [umami.is/docs](https://umami.is/docs/).

## Docker

Official images do not contain this fork's patches:

```bash
docker pull docker.umami.is/umami-software/umami:latest
```

To run **this** tree with Compose (PostgreSQL included), set `APP_SECRET` in `.env` first. Compose refuses to start without it.

```bash
docker compose up -d
```

## Updates

This fork is meant to stay close to upstream. After pulling, reinstall and rebuild:

```bash
git pull
pnpm install
pnpm build
```

Upstream itself is [umami-software/umami](https://github.com/umami-software/umami).
