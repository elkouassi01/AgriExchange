require('dotenv').config({ path: require('path').join(__dirname, '.env') });

// Validation des variables critiques au demarrage
const REQUIRED_ENV = ['JWT_SECRET'];
const missing = REQUIRED_ENV.filter((k) => !process.env[k]);
if (missing.length) {
  console.error('[ENV] Variables manquantes:', missing.join(', '));
  console.error('[ENV] Copiez server/.env.example en server/.env et remplissez les valeurs.');
  process.exit(1);
}
if (process.env.NODE_ENV === 'production' && process.env.JWT_SECRET === 'CHANGE_ME_STRONG_RANDOM_SECRET') {
  console.error('[ENV] JWT_SECRET utilise la valeur par defaut — changez-la en production!');
  process.exit(1);
}

const express = require('express');
const http = require('http');
const { Server: SocketIOServer } = require('socket.io');
const cors = require('cors');
const path = require('path');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const hpp = require('hpp');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const { testMysqlConnection } = require('./config/mysql');
const msgRepo = require('./repositories/mysqlMessageRepository');
const mysqlUserRepository = require('./repositories/mysqlUserRepository');
const { sendPushToUser } = require('./utils/pushNotificationService');

const errorHandler = require('./middlewares/errorHandler');

const authRoutes = require('./routes/auth');
const productsRoutes = require('./routes/products');
const adminRoutes = require('./routes/adminRoutes');
const cinetpayNotifyRoutes = require('./routes/cinetpayNotify');
const chatRoutes = require('./routes/chatRoutes');
const paiementRoutes = require('./routes/paiement');
const inscriptionGratuiteRoutes = require('./routes/inscriptionGratuite');
const productPaymentsRoutes = require('./routes/productPayments');
const contactRequestsRoutes = require('./routes/contactRequests');
const sponsoredRepo = require('./repositories/mysqlSponsoredRepository');
const notificationService = require('./utils/notificationService');
const reviewsRoutes = require('./routes/reviews');
const moderationRoutes = require('./routes/moderation');
const categoriesRoutes = require('./routes/categoriesRoutes');
const mapRoutes = require('./routes/mapRoutes');
const countriesRoutes = require('./routes/countries');
const notificationsRoutes = require('./routes/notifications');
const { startBackgroundJobs } = require('./utils/startupJobs');
const { checkDatabase, checkWhatsApp } = require('./utils/healthChecks');

const app = express();
const httpServer = http.createServer(app);
const PORT = process.env.PORT || 5000;
// En production, HOST=127.0.0.1 : seul Apache (reverse proxy) joint l'API. Exposée en direct,
// elle accepterait un X-Forwarded-For forgé (trust proxy) et le rate limiting serait contournable.
const HOST = process.env.HOST || undefined;

const getCorsOrigins = () => {
  const origins = [];

  if (process.env.NODE_ENV !== 'production') {
    origins.push('http://localhost:5173', 'http://localhost:3000');
  }

  if (process.env.CORS_ORIGIN) {
    const envOrigins = process.env.CORS_ORIGIN.split(',').map((origin) => origin.trim());
    origins.push(...envOrigins.filter((origin) => !origins.includes(origin)));
  }

  origins.push('https://vivrimarket.com', 'https://www.vivrimarket.com');

  return [...new Set(origins)];
};

const corsOptions = {
  origin(origin, callback) {
    if (!origin) {
      return callback(null, true);
    }

    const allowedOrigins = getCorsOrigins();
    if (allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Requested-With',
    'Accept',
    'Origin',
    'Access-Control-Request-Method',
    'Access-Control-Request-Headers',
  ],
  exposedHeaders: ['Content-Range', 'X-Content-Range'],
  maxAge: 86400,
};

app.set('trust proxy', 1);
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(hpp());
app.use(cookieParser());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

if (process.env.NODE_ENV !== 'production') {
  app.use(morgan('dev'));
  console.log('Development mode enabled');
} else {
  app.use(morgan('combined'));
  console.log('Production mode enabled');
}

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'development' ? 10000 : 100,
  message: {
    success: false,
    message: 'Too many requests from this IP. Please retry in 15 minutes.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

app.use('/api/', limiter);

const connectToMysql = async () => {
  await testMysqlConnection();
  console.log('MySQL connected');
  const { ensureTables } = require('./repositories/mysqlContactRequestRepository');
  await ensureTables();
  // product_sponsor_payments doit exister avant ensureColumns() (qui lui ajoute des
  // colonnes) et avant tout SELECT produit (baseSelect y fait une sous-requête pour
  // les vues gagnées grâce au sponsoring) — sans ça, toute la liste des denrées
  // planterait sur une base neuve tant qu'aucun sponsoring payant n'a été acheté.
  await sponsoredRepo.ensureTable();
  const { ensureIndexes, ensureColumns, ensureAuditLogsTable, ensureMessagesSenderNullable, ensureCategoriesTable, ensureSellerReviewsTable, ensureAppSettingsTable, ensurePaymentProvidersTable, ensureUserSubscriptionsUnique, ensurePushTokensTable, ensureContactRelaySchema } = require('./utils/dbMigrations');
  await ensureColumns();
  await ensureContactRelaySchema();
  await ensureIndexes();
  await ensureAuditLogsTable();
  await ensureMessagesSenderNullable();
  await ensureCategoriesTable();
  await ensureSellerReviewsTable();
  await ensureAppSettingsTable();
  await ensurePaymentProvidersTable();
  await ensureUserSubscriptionsUnique();
  await ensurePushTokensTable();
};

const connectToDatabase = async () => {
  try {
    await connectToMysql();
  } catch (err) {
    console.warn(`MySQL indisponible: ${err.message}`);
  }
};

app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
  maxAge: '7d',
  setHeaders: (res, filePath) => {
    if (/\.(jpg|jpeg|png|gif|webp)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=604800');
    }
    res.setHeader('Access-Control-Allow-Origin', '*');
  },
}));

app.use('/api/v1/auth', authRoutes);
app.use('/api/v1/inscription-gratuite', inscriptionGratuiteRoutes);
app.use('/api/v1/products', productsRoutes);
app.use('/api/v1/admin', adminRoutes);
app.use('/api/v1/cinetpay-notify', cinetpayNotifyRoutes);
app.use('/api/v1/paiement', paiementRoutes);
app.use('/api/v1/chat', chatRoutes);

app.use('/api/v1/product-payments', productPaymentsRoutes);
app.use('/api/v1/contact-requests', contactRequestsRoutes);
app.use('/api/v1/reviews', reviewsRoutes);
app.use('/api/v1/moderation', moderationRoutes);
app.use('/api/v1/categories', categoriesRoutes);
app.use('/api/v1/map', mapRoutes);
app.use('/api/v1/countries', countriesRoutes);
app.use('/api/v1/notifications', notificationsRoutes);

app.get('/api/v1/health', (req, res) => {
  res.status(200).json({
      status: 'OK',
      databaseProvider: 'mysql',
      env: process.env.NODE_ENV || 'development',
      timestamp: new Date().toISOString(),
    corsOrigins: getCorsOrigins(),
    domain: 'vivrimarket.com',
  });
});

// Contrôles réels pour la surveillance externe (UptimeRobot) : 200 si OK, 503 sinon
app.get('/api/v1/health/db', async (req, res) => {
  const { httpStatus, body } = await checkDatabase({
    ping: () => require('./config/mysql').getMysqlPool().query('SELECT 1'),
  });
  res.status(httpStatus).json(body);
});

app.get('/api/v1/health/whatsapp', (req, res) => {
  const whatsapp = require('./utils/whatsappClient');
  const { httpStatus, body } = checkWhatsApp({
    enabled: process.env.WHATSAPP_ENABLED !== 'false',
    ready: whatsapp.isWhatsAppReady(),
    qr: whatsapp.hasPendingQr(),
  });
  res.status(httpStatus).json(body);
});

app.get('/api/v1/cors-test', (req, res) => {
  res.status(200).json({
    message: 'CORS test succeeded',
    origin: req.headers.origin || 'No origin',
    allowedOrigins: getCorsOrigins(),
  });
});

app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: 'Route not found',
    path: req.path,
    method: req.method,
  });
});

app.use(errorHandler);

// ── Socket.IO ────────────────────────────────────────────────────────────────
const io = new SocketIOServer(httpServer, {
  cors: { origin: getCorsOrigins(), credentials: true },
});

// Le service de messagerie émet par Socket.IO (messages venant aussi de l'API REST et de WhatsApp)
const chatService = require('./services/chatService');
chatService.setEmitter((rooms, evt, payload) => io.to(rooms).emit(evt, payload));

// Auth JWT pour les sockets
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(new Error('Non authentifié'));
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    socket.userId = decoded.id || decoded._id || decoded.userId;
    next();
  } catch {
    next(new Error('Token invalide'));
  }
});

io.on('connection', (socket) => {
  // Chaque utilisateur rejoint sa propre salle personnelle
  socket.join(socket.userId);

  socket.on('send_message', async ({ receiverId, texte, produitId }) => {
    if (!receiverId || !texte?.trim()) return;
    try {
      // Enregistre, émet 'new_message' aux deux salles et relaie sur WhatsApp si contact payé
      await chatService.send({
        senderId: socket.userId,
        receiverId,
        texte: texte.trim(),
        produitId: produitId || null,
      });

      // Push "Nouveau message" au destinataire — s'il a l'app ouverte sur cette
      // conversation, l'event socket ci-dessus suffit déjà ; la notif système ne
      // fait pas de mal en plus (pas de logique de suppression au premier plan ici).
      mysqlUserRepository.findUserById(socket.userId).then((sender) => {
        sendPushToUser(receiverId, {
          title: `${sender?.nom || 'Nouveau message'}`,
          body: texte.trim().slice(0, 120),
          data: { type: 'new_message', otherUserId: socket.userId },
        }).catch(() => {});
      }).catch(() => {});
    } catch (err) {
      console.error('[Socket send_message]', err.message);
    }
  });

  socket.on('mark_read', async ({ otherUserId }) => {
    if (!otherUserId) return;
    await msgRepo.markConversationAsRead(socket.userId, otherUserId).catch(() => {});
  });

  socket.on('disconnect', () => {});
});
// ─────────────────────────────────────────────────────────────────────────────

// Rappel de renouvellement — prévient un vendeur par WhatsApp/email quand son
// sponsoring payant expire dans moins de 48h, une seule fois par sponsoring.
const remindExpiringSponsorships = async () => {
  try {
    const rows = await sponsoredRepo.getExpiringSoon();
    for (const row of rows) {
      await notificationService.sendSponsorExpiringSoon(
        row.seller_id, row.seller_contact, row.seller_email, row.product_nom, row.end_date,
      );
      await sponsoredRepo.markReminderSent(row.id);
    }
  } catch (err) {
    console.error('[sponsor reminder cron]', err.message);
  }
};

let server;

const startServer = async () => {
  try {
    await connectToDatabase();

    server = httpServer.listen(PORT, HOST, () => {
      const mode = process.env.NODE_ENV === 'production' ? 'production' : 'development';
      console.log(`Server listening on ${HOST || 'all interfaces'}:${PORT} (${mode})`);
      console.log('Database provider: mysql');
      console.log(`Allowed CORS origins: ${getCorsOrigins().join(', ')}`);
      console.log(`Cloudinary cloud: ${process.env.CLD_CLOUD || 'not configured'}`);

      // WhatsApp + cron (ne bloque pas le démarrage)
      // WhatsApp (+ surveillance) si activé ; échéances des contacts payés dans tous les cas
      startBackgroundJobs({ whatsappEnabled: process.env.WHATSAPP_ENABLED !== 'false' });

      // Cron : expirer les sponsorisations payantes + rappel de renouvellement, toutes les heures
      setInterval(() => {
        sponsoredRepo.expireOldSponsorships();
        remindExpiringSponsorships();
      }, 60 * 60 * 1000); // toutes les heures
      sponsoredRepo.expireOldSponsorships(); // run immédiatement au démarrage
      remindExpiringSponsorships();
    });
  } catch (err) {
    console.error(`Server startup failed: ${err.message}`);
    process.exit(1);
  }
};

startServer();

// Arrêt (PM2 envoie SIGINT, systemd/docker SIGTERM) : fermer le Chrome de WhatsApp avant de
// sortir, sinon il verrouille la session et le prochain démarrage de WhatsApp reste bloqué.
// PM2 tue le processus 1,6 s après la demande : shutdownWhatsApp ne prend jamais plus de ~1,2 s.
let stopping = false;
const gracefulStop = async (signal) => {
  if (stopping) return;
  stopping = true;
  console.log(`Stopping server (${signal})...`);
  if (server) server.close();
  try {
    const result = await require('./utils/whatsappClient').shutdownWhatsApp();
    console.log(`WhatsApp fermé (${result})`);
  } catch (err) {
    console.error('Fermeture WhatsApp :', err.message);
  }
  process.exit(0);
};
process.on('SIGINT', () => gracefulStop('SIGINT'));
process.on('SIGTERM', () => gracefulStop('SIGTERM'));

process.on('unhandledRejection', (err) => {
  console.error('Unhandled rejection:', err);
  if (!server) {
    process.exit(1);
  }

  server.close(() => process.exit(1));
});
