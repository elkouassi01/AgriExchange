# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

AgriExchange (deployed as **vivrimarket.com**) is a marketplace connecting farmers (agriculteurs) to buyers (consommateurs) in West Africa. Users pay via CinetPay (XOF currency). Real-time messaging is built on Socket.IO.

## Repository Structure

```
AgriExchange/
├── package.json          # Backend root — scripts run from here
├── server/               # Node.js + Express API (port 5000)
│   ├── server.js         # Entry point: Express, Socket.IO, DB connect
│   ├── config/           # mysql.js, db.js, postgres.js, upload.js
│   ├── routes/           # All routes under /api/v1/
│   ├── controllers/      # Business logic
│   ├── repositories/     # mysql*.js (active DB layer)
│   ├── middlewares/      # auth.js (JWT), accessMiddleware.js, errorHandler.js
│   ├── utils/            # emailService, paymentService, providers/ (cinetpay, cinetpay_legacy...), dbMigrations.js
│   └── scripts/          # initMysql.js, migrate-to-mysql.js
└── client/               # React 19 + Vite frontend
    ├── src/
    │   ├── App.jsx        # Router + ProtectedRoute by role
    │   ├── config/api.js  # API URL auto-detection (local vs prod)
    │   ├── contexts/      # UserContext.jsx (auth session), SocketContext.jsx
    │   ├── components/    # Pages + UI components (flat structure)
    │   ├── pages/admin/   # Admin-only pages
    │   └── services/      # axiosConfig.js (withCredentials: true)
    └── dist/              # Production build (deployed to VPS)
```

## Commands

### Backend (run from repo root `AgriExchange/`)
```bash
npm run dev          # Start with nodemon (development)
npm start            # Start without nodemon (production)
npm run db:mysql:init     # Create MySQL tables from scratch
npm run db:mysql:migrate  # Migrate data to MySQL
```

### Frontend (run from `AgriExchange/client/`)
```bash
npm run dev      # Vite dev server on http://localhost:5173
npm run build    # Production build → client/dist/
npm run lint     # ESLint
npm run preview  # Preview production build locally
```

### Deploy to production
Access is by SSH key (`root@185.98.128.20`) — no password prompt is possible from Claude Code (`!` has no TTY).

```bash
# Frontend — from client/. VITE_API_BASE_URL MUST be overridden: client/.env.production
# hardcodes https://vivrimarket.com/api/v1, which breaks CORS on any other domain.
VITE_API_BASE_URL=/api/v1 npm run build
tar -czf dist.tgz -C dist . && scp dist.tgz root@185.98.128.20:/root/
ssh root@185.98.128.20 "cd /var/www/agriexchange && rm -rf client/dist/* && tar -xzf /root/dist.tgz -C client/dist --no-same-owner"

# Backend — send ONLY server/, package.json, package-lock.json (git archive HEAD is safest).
# Never send server/.env, server/uploads, or server/.wwebjs_auth (WhatsApp session).
ssh root@185.98.128.20 "cd /var/www/agriexchange && npm ci --omit=dev && pm2 restart agriexchange-api"
```

`server/.env` lives only on the VPS (mode 600) and is not overwritten by deploys. `server.js` loads `server/.env`, but `scripts/initMysql.js` loads `.env` from the cwd — export it first: `set -a; . server/.env; set +a; npm run db:mysql:init`.

When building from a git worktree, don't link `node_modules` with a junction and then `git worktree remove --force`: it follows the junction and empties the real `node_modules`.

## Architecture

### Database
`DATABASE_PROVIDER` env var controls the active DB. Currently **MySQL** in production. The repository layer (`server/repositories/mysql*.js`) abstracts all queries. On every startup, `server/utils/dbMigrations.js` runs `ALTER TABLE` to add any missing columns — new columns must be registered there instead of modifying `initMysql.js`.

### Authentication
Dual-token: httpOnly cookie (set by server) + JWT stored in `localStorage`. `UserContext` calls `GET /api/v1/auth/me` on startup to restore session. Axios (`axiosConfig.js`) sends `withCredentials: true` on every request. A global 401 interceptor in `UserContext` clears the session automatically.

Three roles: `agriculteur`, `consommateur`, `admin`. `ProtectedRoute` in `App.jsx` enforces role-based access.

### API URL Resolution (`client/src/config/api.js`)
- Local browser (localhost): uses `/api/v1` (relative, proxied by Vite)
- Production: uses `VITE_API_BASE_URL` env var, or falls back to `/api/v1` (works because Apache proxies `/api/` to port 5000). Build with `VITE_API_BASE_URL=/api/v1` so the same bundle works on every domain.

### Payment Flow
CinetPay v1 handles payments via the official `cinetpay-js` SDK, called **server-side only** (no API credentials in the browser). Three checkout entry points — subscription (`server/routes/paiement.js`), seller-contact unlock (`server/routes/productPayments.js`), product sponsoring (`server/routes/products.js`) — all call `server/utils/paymentService.js`, which dispatches to the active provider adapter under `server/utils/providers/` (`cinetpay.js` by default). The active provider is whichever of `cinetpay` / `cinetpay_legacy` is toggled on in the admin "Moyens de paiement" tab (table `payment_providers`); `paydunya`/`stripe` adapters exist but can't be activated for checkout — no webhook receiver exists for their payload format yet.

Each initiated transaction is recorded in `payment_transactions` (`server/utils/paymentTransactions.js`) mapping `transaction_id → provider_id`, so the corresponding webhook/status-check always re-verifies against the correct provider even if the admin switches providers later. Webhooks (`POST /api/v1/cinetpay-notify`, `POST /api/v1/product-payments/webhook`, `POST /api/v1/products/sponsor/webhook`) never trust the incoming payload — they always call `paymentService.checkPayment()` to re-verify status with CinetPay before crediting anything.

Provider credentials: enter them via the admin UI (stored in `payment_providers.config`), or set `CINETPAY_APIKEY` / `CINETPAY_API_PASSWORD` / `CINETPAY_COUNTRY` / `CINETPAY_ENV` env vars, which `providers/cinetpay.js` falls back to when no DB config is set.

### Image Storage
Cloudinary (configured via `CLD_CLOUD`, `CLD_KEY`, `CLD_SECRET`) or local `server/uploads/`. `buildUploadUrl()` in `config/api.js` resolves both.

### Real-time Messaging
Socket.IO server on the same HTTP server. Auth via JWT in `socket.handshake.auth.token`. Each user joins a personal room (their userId). Events: `send_message`, `new_message`, `mark_read`.

## Production Environment

The VPS was reinstalled in Dec 2026; the old IP `31.207.37.95` and the old Nginx setup no longer exist.

- **VPS**: LWS hosting, IP `185.98.128.20`, Debian 13, hostname `vps127995.serveur-vps.net`. ISPConfig is installed (its panel uses ports 8080/8081 — don't touch)
- **App path**: `/var/www/agriexchange/` (backend in `server/`, built frontend in `client/dist/`, env in `server/.env`)
- **Process manager**: PM2, process name `agriexchange-api`, started on boot (`pm2 save` + systemd)
- **Runtime / DB**: Node 20, MariaDB (database and user `agriexchange`)
- **Web server**: Apache (not Nginx) — vhosts in `/etc/apache2/sites-available/vivrimarket.conf`: one `:443` vhost per domain, each with its own cert; serves `client/dist/` (SPA fallback to `index.html`) and proxies `/api/`, `/uploads/` and `/socket.io/` (websocket) to `127.0.0.1:5000`. Edit that file by hand: `certbot --apache` rewrites and duplicates vhosts. Always `apache2ctl configtest` before `systemctl reload apache2`
- **Domains**: **vivrimarket.net** + `www` (GoDaddy DNS, A records → `185.98.128.20`) is the live domain; `https://vps127995.serveur-vps.net` also works. **vivrimarket.com** is unreachable (GoDaddy account access lost; DNS is a parking page) — it is still listed in `CORS_ORIGIN` for when it's recovered
- **SSL**: Let's Encrypt via Certbot (`certbot.timer` active), auto-renews; check with `certbot renew --dry-run`. Certs: `vivrimarket.net` (expires 2027-03-13) and `vps127995.serveur-vps.net_ecc`
- **Public URLs in `server/.env`**: `CLIENT_URL` and `SERVER_URL` are `https://vivrimarket.net` (used for CinetPay return/notify URLs); `CORS_ORIGIN` is a comma-separated list
- **Admin account**: no public way to create one — register normally, then `UPDATE users SET role='admin' WHERE email=...` in MariaDB

### Still to do (as of 2026-12-14)
- CinetPay: whitelist `185.98.128.20`, enter production credentials in the admin UI (`CINETPAY_ENV` is still `sandbox`)
- Brevo: authenticate `vivrimarket.net` (SPF/DKIM) and change `EMAIL_FROM` (still `noreply@vivrimarket.com`) — until then password-reset e-mails may not be delivered
- Server hardening: MariaDB listens on `0.0.0.0:3306` and `ufw` is inactive; change the root password

## Key Business Rules

- Farmer subscription promo (free inscription) active until `2026-12-31` — controlled by `PROMO_FIN_AGRICULTEUR` in `client/src/config/constants.js`
- Accessing seller contact details costs 150 XOF (consumer) or 300 XOF (visitor) — `PRICE_CONSUMER` / `PRICE_VISITOR` in `constants.js`, must match `server/routes/productPayments.js`
- Rate limiting: 100 requests per 15 min in production (applied to `/api/` only)
- WhatsApp notifications: the code only disables them when `WHATSAPP_ENABLED=false` is set **explicitly** (`!== 'false'` in `server.js`), so production sets it in `server/.env`. Otherwise it launches Puppeteer/Chrome, which is not installed on the VPS
