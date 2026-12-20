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
│   ├── config/           # mysql.js, upload.js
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
**MySQL/MariaDB only.** The legacy MongoDB and PostgreSQL code (models, `pg*` repositories, `isMysql()` branches, `DATABASE_PROVIDER`) was removed on 2026-12-18; use git history if you ever need it. The repository layer (`server/repositories/mysql*.js`) abstracts all queries. On every startup, `server/utils/dbMigrations.js` runs `ALTER TABLE` to add any missing columns — new columns must be registered there instead of modifying `initMysql.js`.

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
Socket.IO server on the same HTTP server. Auth via JWT in `socket.handshake.auth.token`. Each user joins a personal room (their userId). Events: `send_message`, `new_message`, `mark_read`. Every message — socket, `POST /chat/send`, or incoming WhatsApp — goes through `server/services/chatService.send()`, which saves it, emits `new_message` and handles the WhatsApp relay below.

### Paid contact → conversation relayed over WhatsApp
Spec: `docs/superpowers/specs/2026-12-17-contact-chat-whatsapp-design.md`. Business rules live in `server/utils/contactRules.js`.
- A confirmed contact payment (webhook **and** `/product-payments/:id/check`, deduplicated by `UNIQUE(contact_requests.payment_id)`) calls `services/contactService.openContactFromPayment()`: it finds or creates the buyer, records the contact (72 h deadline), and sends an opening message from the buyer to the seller.
- **Light account** (`users.compte_leger = 1`): created for a visitor who pays without an account, from the WhatsApp number they entered (now required). Its e-mail is `<digits>@compte-leger.invalid`, which `emailService` never sends to. It is activated **only** by "Mot de passe oublié" (OTP on the number). A registration with that number is refused with a hint, because reclaiming it without an OTP would expose its conversations. An unverified account holding a buyer's number is converted into a light account when that buyer pays.
- Messages between a buyer and seller with a non-refunded contact are relayed to the recipient's WhatsApp (`services/whatsappRelay.js` queue: one send at a time, ≥1.5 s apart, 3 tries). Replies arriving on WhatsApp (`services/whatsappInbound.js`) are routed to the conversation of the quoted message (`whatsapp_relay_links`). An unquoted reply is routed only if the sender has a single counterpart over the last 30 days; otherwise they are asked to use "Répondre". Nothing is ever guessed. The sender is identified by `msg.getContact().number`, falling back to `getContactLidAndPhone`, because `msg.from` may be an `…@lid` id. Messages that are not routed are logged as `[WhatsApp] Message non transmis (<reason>)`.
- The seller's **first message** (platform or WhatsApp) makes the contact `responded`, which counts as a sale. After 72 h without one, the hourly cron (`processExpiredContacts`) re-checks the messages table, then sets the contact `expired`, suspends the seller and adds a penalty of `ceil(amount × 110 %)` (165 / 330 FCFA). The admin refunds the buyer by hand (Mobile Money) and records it in **Admin → Contacts & ventes**, which is also where sellers are reactivated.

## Production Environment

The VPS was reinstalled in Dec 2026; the old IP `31.207.37.95` and the old Nginx setup no longer exist.

- **VPS**: LWS hosting, IP `185.98.128.20`, Debian 13, hostname `vps127995.serveur-vps.net`. ISPConfig is installed (its panel uses ports 8080/8081 — don't touch)
- **App path**: `/var/www/agriexchange/` (backend in `server/`, built frontend in `client/dist/`, env in `server/.env`)
- **Process manager**: PM2, process name `agriexchange-api`, started on boot (`pm2 save` + systemd)
- **Runtime / DB**: Node 20, MariaDB (database and user `agriexchange`)
- **Web server**: Apache (not Nginx) — vhosts in `/etc/apache2/sites-available/vivrimarket.conf`: one `:443` vhost per domain, each with its own cert; serves `client/dist/` (SPA fallback to `index.html`) and proxies `/api/`, `/uploads/` and `/socket.io/` (websocket) to `127.0.0.1:5000`. Edit that file by hand: `certbot --apache` rewrites and duplicates vhosts. Always `apache2ctl configtest` before `systemctl reload apache2`
- **Domains**: **vivrimarket.net** + `www` (GoDaddy DNS, A records → `185.98.128.20`) is the live domain; `https://vps127995.serveur-vps.net` also works. **vivrimarket.com** is unreachable (GoDaddy account access lost; DNS is a parking page) — it is still listed in `CORS_ORIGIN` for when it's recovered
- **SSL**: Let's Encrypt via Certbot (`certbot.timer` active), auto-renews; check with `certbot renew --dry-run`. Certs: `vivrimarket.net` (re-issued 2026-12-20, expires 2027-03-20) and `vps127995.serveur-vps.net_ecc`.
  - Renewal uses **webroot `/usr/local/ispconfig/interface/acme`**. ISPConfig's global alias (`sites-enabled/999-acme.conf`) serves every `/.well-known/acme-challenge/` from there, so `client/dist` does not work as a webroot.
  - The deploy hook `/etc/letsencrypt/renewal-hooks/deploy/reload-apache.sh` reloads Apache, after `configtest`.
  - **Incident of 2026-12-20:** ISPConfig's nightly cleanup (`cron.d/800-letsencrypt_cleanup`, `le_auto_cleanup=y`, `le_revoke_before_delete=y`) revoked and deleted the vivrimarket.net cert, because ISPConfig does not manage it. Apache then failed to start and the site was down for about 9 h. Fix: added `vivrimarket.net,www.vivrimarket.net` to `le_auto_cleanup_denylist` in `dbispconfig.server.config` (`[web]` section). Any new manually issued cert must be added there too.
- **E-mail (Brevo SMTP, working since 2026-12-18)**:
  - Account settings: SMTP login `aadff2001@smtp-brevo.com`, SMTP key `vivrimarket-serveur` in `SMTP_PASS` (**expires 2027-12-18**), `EMAIL_FROM=noreply@vivrimarket.net`.
  - Brevo only accepts SMTP from authorized IPs: `185.98.128.20` is authorized under Settings → Security → Authorized IPs. If the server IP changes, add it there or every send fails with `535 Authentication failed`.
  - `vivrimarket.net` is authenticated in Brevo: `brevo-code` TXT, DKIM CNAMEs `brevo1`/`brevo2._domainkey`, and GoDaddy's existing `_dmarc`.
  - E-mails are branded "VivriMarket" (`SENDER_NAME` in `emailService.js`).
- **Public URLs in `server/.env`**: `CLIENT_URL` and `SERVER_URL` are `https://vivrimarket.net` (used for CinetPay return/notify URLs); `CORS_ORIGIN` is a comma-separated list
- **Admin account**: no public way to create one — register normally, then `UPDATE users SET role='admin' WHERE email=...` in MariaDB
- **Network exposure** (since 2026-12-17):
  - The API listens on `127.0.0.1:5000` only (`HOST=127.0.0.1` in `server/.env`). Never expose it directly: with `trust proxy 1` a forged `X-Forwarded-For` would bypass rate limiting
  - MariaDB listens on loopback only (`/etc/mysql/mariadb.conf.d/99-local-only.cnf`: `127.0.0.1,::1`). Keep `::1`: the app's `MYSQL_HOST=localhost` resolves to IPv6
  - `ufw` is active, default deny incoming: SSH (rate-limited), web, ISPConfig 8080/8081, mail, FTP 21 + passive 40110-40210, DNS 53. Before changing rules, schedule a rollback (`systemd-run --on-active=300 /usr/sbin/ufw --force disable`) and cancel it only after a fresh SSH login works. fail2ban (nftables) is active

### Still to do (as of 2026-12-17)
- SSH: change the root password; consider `PasswordAuthentication no` (key login works; fail2ban had banned 140 IPs by 2026-12-17)

## Key Business Rules

- Farmer subscription promo (free inscription) active until `2026-12-31` — controlled by `PROMO_FIN_AGRICULTEUR` in `client/src/config/constants.js`
- Accessing seller contact details costs 150 XOF (consumer) or 300 XOF (visitor) — `PRICE_CONSUMER` / `PRICE_VISITOR` in `constants.js`, must match `server/routes/productPayments.js`
- Rate limiting: 100 requests per 15 min in production (applied to `/api/` only)
- WhatsApp notifications: the code only disables them when `WHATSAPP_ENABLED=false` is set **explicitly** (`!== 'false'` in `server.js`). Production currently has `WHATSAPP_ENABLED=true`: whatsapp-web.js runs a Puppeteer Chrome (`/root/.cache/puppeteer`, ~1 GB RAM) with its session in `/var/www/agriexchange/.wwebjs_auth` (relative to PM2's cwd; never overwrite it on deploy). Linked on 2026-12-17 to the VivriMarket number +212 779 440 961. If the session gets stuck (`WhatsApp init error: Waiting failed`, no QR), move that folder aside and restart; scanning the QR is hard, so link with a pairing code instead: a standalone `whatsapp-web.js` client with `pairWithPhoneNumber: { phoneNumber }` emits a `code` event (8 characters, valid 3 min), then copy its `LocalAuth` folder to `.wwebjs_auth` with the API stopped. **Watchdog** (`server/utils/whatsappWatchdog.js`, since 2026-12-18): if WhatsApp is neither ready nor showing a QR for 5 min, the process exits and PM2 restarts it. That is what unblocked a silent 9-hour outage after the VPS rebooted on 2026-12-17. A pending QR never triggers a restart. There are at most 3 restarts per hour (history in `/tmp/vivrimarket-whatsapp-watchdog.json`), then `[WhatsApp] Surveillance : abandon…` is logged. PM2's systemd unit also waits for `network-online.target` (drop-in `/etc/systemd/system/pm2-root.service.d/network-online.conf`). When killing processes over SSH, never `pkill -f` a pattern that appears in your own command line: it kills the SSH shell itself. **Lifecycle** (`server/utils/whatsappLifecycle.js`, since 2026-12-18): on SIGINT/SIGTERM the API closes Chrome within 1.2 s, and at startup it kills any orphan Chrome of the session and removes its `Singleton*` locks. "Ready" also requires the Chrome browser to be connected. **Open issue:** after a restart, WhatsApp still fails intermittently (about 1 time in 2 during the tests of 2026-12-18). Either it stays stuck at startup, or it connects and Chrome exits 1–2 min later, with no WhatsApp `disconnected` event. The watchdog recovers in 5–6 min, but at 3 restarts/hour it can give up. The cause is unknown: not OOM, not the SSH session, not our `pkill`. Chrome's exit code or signal is now logged as `[WhatsApp] Chrome (pid …) terminé — code …, signal …`; read it at the next occurrence. Avoid needless API restarts. OTP delivery reports which channel actually worked (`server/utils/otpDelivery.js`)
