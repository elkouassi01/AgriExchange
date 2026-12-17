# Contact payé → conversation relayée par WhatsApp — plan d'implémentation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Objectif :** un paiement de contact ouvre une conversation acheteur ↔ vendeur. Cette conversation est relayée dans les deux sens par le WhatsApp VivriMarket. Le premier message du vendeur dans les 72 h en fait une vente, sinon le vendeur reçoit une pénalité de 110 % et le remboursement est confié à l'admin.

**Architecture :** la logique métier vit dans de petits services (`server/services/`). Ils reçoivent leurs dépendances (dépôts SQL, envoi WhatsApp, émission socket) en dernier paramètre, ce qui permet de les tester avec des doublures, sans base de données. Les routes, le socket et le client WhatsApp ne font qu'appeler ces services. L'envoi WhatsApp est isolé dans `whatsappRelay.js`, pour pouvoir passer plus tard à l'API Meta.

**Stack :** Node 20, Express 4, mysql2, Socket.IO 4, whatsapp-web.js 1.34, `node:test` (intégré, aucune dépendance ajoutée) ; React 19 + Vite côté client.

**Spec :** `docs/superpowers/specs/2026-12-17-contact-chat-whatsapp-design.md`

## Contraintes globales

- Délai de réponse du vendeur : **72 h** (`CONTACT_DELAY_HOURS = 72`).
- Pénalité : `Math.ceil(amount * 110 / 100)` en arithmétique entière, soit 150 → **165** et 300 → **330**.
- Prix inchangés : `PRICE_CONSUMER = 150`, `PRICE_VISITOR = 300`.
- Statuts `contact_requests` réutilisés : `pending` (en attente), `responded` (établi = vente), `expired` (échec), `refunded`.
- Compte léger : `role = 'consommateur'`, `compte_leger = 1`, `is_verified = 0`, `email = '<chiffres>@compte-leger.invalid'`, mot de passe = bcrypt (coût 12) d'un `crypto.randomBytes(32)` jeté.
- Format d'un message relayé : `*VivriMarket · {produit}* — {nom}:\n{texte}\n\n_Répondez à ce message pour lui répondre._`
- Le relais n'écrit **jamais** de numéro de téléphone dans un message.
- Texte relayé tronqué à **2 000** caractères ; envois WhatsApp espacés d'au moins **1 500 ms**, **3** essais.
- Nouvelles colonnes : uniquement via `server/utils/dbMigrations.js`, jamais `initMysql.js`.
- Tests serveur : `npm test` à la racine (`node --test server/tests/`), sans base de données.

## Points de vigilance

1. **Expéditeur WhatsApp identifié par `…@lid`** au lieu de `…@c.us` : le numéro doit venir de `(await msg.getContact()).number`, sinon la réponse du vendeur est ignorée et il est pénalisé à tort. Test dans la tâche 7.
2. **Numéros écrits différemment** (`+225 07 79 44 09 61` en base, `2250779440961` côté WhatsApp) : ils doivent être reconnus comme le même numéro. Test dans la tâche 1, recherche en base dans la tâche 2.
3. **Le webhook et `/check` arrivent en même temps** pour un même paiement : un seul contact, un seul message d'ouverture. Test dans la tâche 4.
4. **Le vendeur a répondu sur la plateforme, mais WhatsApp était coupé** : l'expiration ne doit pas le pénaliser. Test dans la tâche 8.
5. **Message WhatsApp vide, média, très long, ou venant d'un numéro inconnu** : ignoré, réponse explicative ou texte tronqué, sans plantage. Test dans la tâche 7.

---

### Tâche 1 : règles métier et banc de test

**Fichiers :**
- Create: `server/utils/contactRules.js`
- Create: `server/tests/contactRules.test.js`
- Modify: `package.json` (script `test`)

**Interfaces :**
- Produit :
  - `CONTACT_DELAY_HOURS: 72`
  - `RELAY_MAX_LENGTH: 2000`
  - `normalizePhone(raw: string|null) -> string|null` : chiffres seuls ; `null` s'il y a moins de 8 chiffres
  - `samePhone(a, b) -> boolean`
  - `computePenalty(amount: number) -> number`
  - `formatRelayText({ produitNom, senderLabel, texte }) -> string`

- [ ] **Étape 1 : écrire les tests qui échouent**

```js
test('normalizePhone', () => {
  assert.equal(normalizePhone('+225 07 79 44 09 61'), '2250779440961');
  assert.equal(normalizePhone('2250779440961@c.us'), '2250779440961');
  assert.equal(normalizePhone('12 34'), null);
  assert.equal(normalizePhone(null), null);
});
test('samePhone ignore le format', () => assert.ok(samePhone('+212 779-440-961', '212779440961')));
test('computePenalty = 110 % arrondi au franc supérieur', () => {
  assert.equal(computePenalty(150), 165);
  assert.equal(computePenalty(300), 330);
  assert.equal(computePenalty(151), 167);
});
test('formatRelayText', () => {
  assert.equal(formatRelayText({ produitNom: 'Tomates', senderLabel: 'Awa', texte: 'Bonjour' }),
    '*VivriMarket · Tomates* — Awa:\nBonjour\n\n_Répondez à ce message pour lui répondre._');
  assert.equal(formatRelayText({ produitNom: 'T', senderLabel: 'A', texte: 'x'.repeat(2500) }).includes('x'.repeat(2001)), false);
});
```

- [ ] **Étape 2 :** dans `package.json`, `"test": "node --test server/tests/"`. Lancer `npm test` → les tests échouent (module introuvable).
- [ ] **Étape 3 :** implémenter `server/utils/contactRules.js`. Écrire `computePenalty` en entiers, sans `* 1.1` : `150 * 1.1` donne 165,000…03, ce qui arrondirait à 166.
- [ ] **Étape 4 :** `npm test` → tout passe.
- [ ] **Étape 5 :** commit `feat(contact): règles de délai, pénalité et format des messages relayés`.

### Tâche 2 : schéma et dépôts SQL

**Fichiers :**
- Modify: `server/utils/dbMigrations.js` (`REQUIRED_COLUMNS`, nouvelle fonction `ensureContactRelaySchema`, export)
- Modify: `server/server.js` (appel de `ensureContactRelaySchema` au démarrage, à côté des autres `ensure*`)
- Modify: `server/repositories/mysqlContactRequestRepository.js`
- Create: `server/repositories/mysqlRelayLinkRepository.js`
- Modify: `server/repositories/mysqlUserRepository.js`
- Modify: `server/repositories/mysqlPaymentRepository.js`
- Create: `server/tests/integration/contactRepo.int.test.js`, ignoré sans `TEST_MYSQL_DATABASE`

**Interfaces :**
- Colonnes à ajouter :
  - `product_payments.buyer_user_id CHAR(36) NULL`, `product_payments.buyer_name VARCHAR(100) NULL`
  - `users.compte_leger TINYINT(1) NOT NULL DEFAULT 0`
  - `contact_requests.buyer_id CHAR(36) NULL`, `contact_requests.amount INT NULL`, `contact_requests.penalty_amount INT NULL`, `contact_requests.established_via ENUM('platform','whatsapp') NULL`
- `ensureContactRelaySchema()` :
  - crée `whatsapp_relay_links(wa_message_id VARCHAR(128) PK, contact_request_id CHAR(36) NOT NULL, recipient_user_id CHAR(36) NOT NULL, created_at DATETIME DEFAULT CURRENT_TIMESTAMP)` ;
  - remplace l'index simple `idx_payment_id` par `UNIQUE uq_cr_payment (payment_id)`, après avoir vérifié qu'il n'y a pas de doublons. En cas de doublons, la fonction journalise un avertissement et n'ajoute pas l'index.
- `contactRequestRepo` (s'ajoute aux fonctions existantes) :
  - `insertIfAbsent({ paymentId, productId, productNom, sellerId, sellerPhone, buyerId, buyerPhone, buyerEmail, amount, expiresAt }) -> { created: boolean, id: string }` : `INSERT IGNORE`, puis relecture par `payment_id`
  - `findOpenBetween(userA, userB) -> row|null` : statut ≠ `refunded`, le plus récent
  - `findLatestOpenForUser(userId) -> row|null` : l'utilisateur comme acheteur ou vendeur, statut ≠ `refunded`
  - `markEstablished(sellerId, buyerId, via) -> number` : passe **tous** les `pending` de ce couple en `responded`, renvoie le nombre de lignes modifiées
  - `getExpiredPending()` (existante, à garder)
  - `hasSellerMessageSince(sellerId, buyerId, since) -> boolean`
  - `expireWithPenalty(id, sellerId, penalty) -> boolean` : transaction ; `UPDATE … WHERE id=? AND status='pending'`, puis sur `users` : `penalty_amount = penalty_amount + ?`, `suspended = 1`, `suspended_at = NOW()`. Renvoie `false` si le contact n'était plus en attente.
  - `markRefunded(id) -> boolean` : `WHERE status='expired'`
  - `getStats() -> { established, pending, toRefund, refunded, revenue }`
  - `listToRefund() -> rows`, avec `seller_replied_late: 0|1`
- `relayLinkRepo` :
  - `save(waMessageId, contactRequestId, recipientUserId)`
  - `find(waMessageId) -> row|null`
- `userRepo` (ajouts) :
  - `findUserByNormalizedContact(digits) -> user|null` : compare `REGEXP_REPLACE(contact,'[^0-9]','')`
  - `createLightUser({ nom, contactDigits, passwordHash }) -> user`
  - `activateLightUser(id)` : `compte_leger = 0`, `is_verified = 1`
  - `mapUserRow` expose `compteLeger`
- `paymentRepo` :
  - `createPendingPayment` accepte en plus `buyerUserId` et `buyerName`
  - nouvelle `findByTransactionId(txId) -> row|null`

- [ ] **Étape 1 :** écrire le test d'intégration, ignoré sans base de test. Il vérifie :
  - deux `insertIfAbsent` avec le même `paymentId` → `created` vaut `true`, puis `false`, avec le même `id` ;
  - `findUserByNormalizedContact('2250779440961')` retrouve un utilisateur enregistré avec `+225 07 79 44 09 61` ;
  - `markRefunded` sur un contact `pending` → `false` ;
  - `expireWithPenalty` appelé deux fois → `true`, puis `false`, et la pénalité du vendeur n'est ajoutée qu'une fois.
- [ ] **Étape 2 :** implémenter les migrations et les dépôts.
- [ ] **Étape 3 :** si une base de test est disponible, lancer `TEST_MYSQL_DATABASE=… node --test server/tests/integration/` → tout passe. Sinon, `node --check` sur chaque fichier modifié, et noter dans le commit que les tests d'intégration n'ont pas tourné.
- [ ] **Étape 4 :** commit `feat(contact): schéma relais WhatsApp, contacts uniques par paiement, dépôts`.

### Tâche 3 : compte léger

**Fichiers :**
- Create: `server/services/lightAccountService.js`
- Create: `server/tests/lightAccountService.test.js`

**Interfaces :**
- Consomme (tâches 1 et 2) : `normalizePhone`, `userRepo.findUserById`, `userRepo.findUserByNormalizedContact`, `userRepo.createLightUser`.
- Produit : `findOrCreateBuyer({ buyerUserId, phone, name }, deps) -> { user, created: boolean }`, avec `deps = { userRepo, hashPassword }`.

- [ ] **Étape 1 : tests**, avec des doublures de `userRepo` :
  - `buyerUserId` connu → renvoie cet utilisateur, `created: false`, et `createLightUser` n'est jamais appelé ;
  - pas de `buyerUserId`, mais le numéro correspond à un compte existant → renvoie ce compte ;
  - numéro inconnu → `createLightUser` est appelé avec `contactDigits: '2250779440961'`, avec `nom` = le nom saisi, ou `'Client ••61'` à défaut ;
  - ni compte ni numéro valide → l'erreur a le code `BUYER_PHONE_REQUIRED`.
- [ ] **Étape 2 :** `npm test` → les tests échouent.
- [ ] **Étape 3 :** implémenter `findOrCreateBuyer`.
- [ ] **Étape 4 :** `npm test` → tout passe.
- [ ] **Étape 5 :** commit `feat(contact): compte léger créé au paiement d'un visiteur`.

### Tâche 4 : ouverture du contact à partir d'un paiement, et paiement

**Fichiers :**
- Create: `server/services/contactService.js` (fonction `openContactFromPayment`)
- Create: `server/tests/openContact.test.js`
- Modify: `server/routes/productPayments.js` (`initiate`, `webhook`, `/check`)
- Modify: `client/src/components/ProductDetail.jsx:240-260`, plus le formulaire visiteur

**Interfaces :**
- Consomme :
  - `findOrCreateBuyer` (tâche 3) ;
  - `paymentRepo.findByTransactionId`, `contactRequestRepo.insertIfAbsent`, `productRepo.findProductById` (tâche 2) ;
  - `chatService.send` (tâche 6, injecté). Tant que la tâche 6 n'est pas faite, le test utilise une doublure.
- Produit : `openContactFromPayment(txId, deps) -> { created: boolean, contactRequestId: string|null }`. Avec `deps = { paymentRepo, productRepo, contactRequestRepo, findOrCreateBuyer, chatSend, notifyByPhone, now }`.

- [ ] **Étape 1 : tests.**
  - Paiement absent ou non payé → `{ created: false }`, aucun effet.
  - Premier appel → `insertIfAbsent` est appelé avec `amount: 150` et `expiresAt` = `now + 72 h`. `chatSend` est appelé **une fois**, avec `senderId = acheteur`, `receiverId = vendeur` et un texte contenant `'Bonjour, je suis intéressé(e) par *Tomates*'`. `notifyByPhone` envoie la confirmation à l'acheteur, avec « 72 heures ».
  - `insertIfAbsent` renvoie `created: false` (deuxième appel, webhook et `/check` simultanés) → ni `chatSend` ni `notifyByPhone`.
  - Pour un compte léger tout juste créé, le message à l'acheteur mentionne « Mot de passe oublié ».
- [ ] **Étape 2 :** `npm test` → les tests échouent. Implémenter `openContactFromPayment`.
- [ ] **Étape 3 :** `npm test` → tout passe.
- [ ] **Étape 4 : brancher dans `productPayments.js`.**
  - `initiate` :
    - pour un visiteur sans `customer_phone` valide (`normalizePhone` renvoie `null`) → réponse 400 : `'Votre numéro WhatsApp est requis pour être mis en relation avec le vendeur.'` ;
    - `decoded.id === product.sellerId` → réponse 400 : `'Vous ne pouvez pas débloquer votre propre denrée.'` ;
    - enregistre `buyerUserId: decoded?.id || null` et `buyerName`.
  - `webhook` : quand le paiement est accepté, appelle `openContactFromPayment(txId)`, sans attendre la réponse et en journalisant les erreurs.
  - `/check` :
    - remplace le bloc de création `contact_requests` + messages WhatsApp (lignes 190-251) par `await openContactFromPayment(tx_id)` ;
    - garde l'envoi push au vendeur, uniquement quand `created` vaut `true` ;
    - la forme de la réponse `{ success, paid, seller }` ne change pas, car l'app mobile en dépend.
- [ ] **Étape 5 : client.**
  - `ProductDetail.jsx` : `customer_phone: user?.contact || visitorInfo?.phone || ''`.
  - Dans le formulaire visiteur, le numéro WhatsApp est obligatoire, avec l'indicatif pays ; reprendre le sélecteur de pays déjà utilisé par `InscriptionPage.jsx`.
  - Afficher le message 400 du serveur.
- [ ] **Étape 6 :** `npm test`, puis `cd client && npx eslint src/components/ProductDetail.jsx && npm run build` → aucune erreur.
- [ ] **Étape 7 :** commit `feat(contact): un paiement de contact ouvre une conversation (webhook et retour client, sans doublon)`.

### Tâche 5 : file d'envoi WhatsApp

**Fichiers :**
- Create: `server/services/whatsappRelay.js`
- Create: `server/tests/whatsappRelay.test.js`
- Modify: `server/utils/whatsappClient.js` (`sendWhatsApp` renvoie aussi `id: sent.id._serialized`)

**Interfaces :**
- Produit : `createRelayQueue({ sendWhatsApp, minIntervalMs = 1500, retries = 3, sleep }) -> { enqueue(phoneDigits, text) -> Promise<{ success: boolean, id: string|null }> }`, ainsi qu'une instance par défaut `relayQueue`.

- [ ] **Étape 1 : tests**, avec un faux `sendWhatsApp` et un faux `sleep` qui enregistre les délais :
  - trois envois → appelés dans l'ordre, avec un délai ≥ 1 500 ms entre deux envois ;
  - un envoi qui échoue deux fois puis réussit → `{ success: true, id }` ;
  - trois échecs → `{ success: false, id: null }`, sans exception ;
  - un `enqueue` qui échoue ne bloque pas le suivant.
- [ ] **Étape 2 :** implémenter la file (chaîne de promesses en série), puis `npm test` → tout passe.
- [ ] **Étape 3 :** commit `feat(whatsapp): file d'envoi espacée avec nouvelles tentatives`.

### Tâche 6 : envoi d'un message, plateforme vers WhatsApp

**Fichiers :**
- Create: `server/services/chatService.js`
- Create: `server/tests/chatService.test.js`
- Modify: `server/server.js` (socket `send_message` → `chatService.send` ; `chatService.setEmitter((rooms, evt, payload) => io.to(rooms).emit(evt, payload))`)
- Modify: `server/controllers/chatController.js` (`envoyerMessage` → `chatService.send`, en gardant la branche Mongo telle quelle)

**Interfaces :**
- Consomme :
  - `formatRelayText` (tâche 1) ;
  - `messageRepo.sendMessage`, `contactRequestRepo.findOpenBetween` et `markEstablished`, `relayLinkRepo.save`, `userRepo.findUserById` (tâche 2) ;
  - `relayQueue.enqueue` (tâche 5).
- Produit :
  - `send({ senderId, receiverId, texte, produitId, via = 'platform' }, deps) -> message` ;
  - `setEmitter(fn)`.

- [ ] **Étape 1 : tests.**
  - Aucun contact entre les deux personnes → message enregistré et émis, **aucun** `enqueue`.
  - Contact `pending`, et l'expéditeur est le vendeur → `markEstablished(vendeur, acheteur, 'platform')` est appelé. L'acheteur est notifié (« Le vendeur a répondu ») **une seule fois**, quand `markEstablished` renvoie plus de 0.
  - Contact ouvert → `enqueue(numéro du destinataire, formatRelayText(...))`. `senderLabel` = `fermeNom` pour un vendeur, sinon le prénom (premier mot de `nom`). Le texte ne contient **aucun** numéro. `relayLinkRepo.save(id, contactId, destinataire)` est appelé si `id` n'est pas `null`.
  - `enqueue` renvoie `success: false` ou lève une exception → `send` renvoie quand même le message enregistré.
  - Contact `refunded` → pas de relais.
- [ ] **Étape 2 :** `npm test` → les tests échouent. Implémenter `chatService`. Les envois WhatsApp sont lancés sans être attendus par l'appelant, mais restent attendus dans les tests via `deps`.
- [ ] **Étape 3 :** brancher le socket et `chatController`, puis `npm test` → tout passe.
- [ ] **Étape 4 :** commit `feat(chat): messages des contacts payés relayés sur WhatsApp, premier message du vendeur = vente`.

### Tâche 7 : réception WhatsApp vers la plateforme

**Fichiers :**
- Create: `server/services/whatsappInbound.js`
- Create: `server/tests/whatsappInbound.test.js`
- Modify: `server/utils/whatsappClient.js:31-35` (`message` → `handleIncoming`)
- Modify: `server/routes/contactRequests.js` (supprimer `handleVendorReply` et son export)

**Interfaces :**
- Consomme : `normalizePhone`, `RELAY_MAX_LENGTH`, `userRepo.findUserByNormalizedContact`, `relayLinkRepo.find`, `contactRequestRepo.findLatestOpenForUser`, `chatService.send`, `relayQueue.enqueue`.
- Produit : `handleIncoming(msg, deps) -> { routed: boolean, reason?: string }`.

- [ ] **Étape 1 : tests**, avec de faux messages `{ from, fromMe, isStatus, type, body, hasQuotedMsg, getQuotedMessage(), getContact() }` :
  - `from: '123@g.us'` (groupe), `fromMe: true` ou `isStatus: true` → `routed: false`, aucun appel ;
  - `from: '98765@lid'` et `getContact()` → `{ number: '212779440961' }` → l'utilisateur est retrouvé par ce numéro. **Point de vigilance 1.**
  - numéro inconnu → `reason: 'unknown_sender'`, aucun envoi ;
  - `type: 'image'` → `enqueue(numéro, 'Seuls les messages texte sont transmis sur VivriMarket.')`, `reason: 'unsupported_type'` ;
  - réponse avec citation d'un message relayé dont `recipient_user_id` est l'expéditeur → `chatService.send` est appelé avec l'autre partie de **ce** contact et `via: 'whatsapp'` ;
  - citation d'un message relayé destiné à **un autre** utilisateur → la citation est ignorée, et le message va au contact le plus récent de l'expéditeur ;
  - pas de citation → contact le plus récent (`findLatestOpenForUser`) ;
  - pas de contact ouvert → `reason: 'no_open_contact'` ;
  - texte de 2 500 caractères → transmis tronqué à 2 000. Texte vide ou uniquement des espaces → ignoré.
- [ ] **Étape 2 :** `npm test` → les tests échouent. Implémenter `handleIncoming`.
- [ ] **Étape 3 :** brancher dans `whatsappClient.js` et supprimer `handleVendorReply`, puis `npm test` → tout passe.
- [ ] **Étape 4 :** commit `feat(whatsapp): réponses WhatsApp ramenées dans la conversation de la plateforme`.

### Tâche 8 : expiration à 72 h, pénalité de 110 %

**Fichiers :**
- Modify: `server/services/contactService.js` (ajout de `processExpiredContacts`)
- Create: `server/tests/expireContacts.test.js`
- Modify: `server/routes/contactRequests.js` (la tâche horaire appelle `processExpiredContacts()`)
- Modify: `server/repositories/mysqlContactRequestRepository.js` (`createContactRequest` et `suspendSeller` deviennent inutiles : les supprimer s'ils ne sont plus utilisés)

**Interfaces :**
- Consomme : `computePenalty`, `contactRequestRepo.getExpiredPending`, `hasSellerMessageSince`, `markEstablished`, `expireWithPenalty`, `notifyByPhone`.
- Produit : `processExpiredContacts(deps) -> { expired: number, rescued: number }`.

- [ ] **Étape 1 : tests.**
  - Contact échu **avec** un message du vendeur depuis `created_at` → `markEstablished(..., 'platform')`, pas de pénalité, `rescued: 1`. **Point de vigilance 4.**
  - Contact échu sans message → `expireWithPenalty(id, vendeur, 165)` pour `amount = 150`, puis deux notifications :
    - vendeur : texte contenant `'72 heures'`, `'165 FCFA'` et `'suspendu'` ;
    - acheteur : texte contenant `'remboursé de 150 FCFA'`.
  - `expireWithPenalty` renvoie `false` (déjà traité) → aucune notification.
  - Ancien contact sans `amount` (créé avant cette version) → la pénalité est calculée sur `product_payments.amount`, sinon sur 300.
- [ ] **Étape 2 :** `npm test` → les tests échouent. Implémenter, puis brancher la tâche horaire.
- [ ] **Étape 3 :** `npm test` → tout passe.
- [ ] **Étape 4 :** commit `feat(contact): sans réponse en 72 h, pénalité de 110 % et remboursement à faire par l'admin`.

### Tâche 9 : activation et reprise du compte léger

**Fichiers :**
- Modify: `server/routes/auth.js` (`/reset-password` : après `updateUserPassword`, appeler `activateLightUser(user.id)` si `user.compteLeger`)
- Modify: `server/repositories/mysqlUserRepository.js` (`reclaimUnverifiedUser` met aussi `compte_leger = 0`)
- Create: `server/tests/registrationHelpers.test.js`

**Interfaces :**
- Consomme : `userRepo.activateLightUser` (tâche 2), `resolveRegistrationTarget` (existante).

- [ ] **Étape 1 : test.** Un compte léger (`isVerified: false`, `derniereConnexion: null`, rôle `consommateur`) trouvé par numéro → `resolveRegistrationTarget` renvoie `{ reusable: ce compte }`, et non un conflit. Utiliser une doublure de `mysqlUserRepository` (via `require.cache` ou en rendant le dépôt injectable par un paramètre optionnel).
- [ ] **Étape 2 :** implémenter les deux modifications, puis `npm test` → tout passe.
- [ ] **Étape 3 :** commit `feat(auth): un compte léger s'active par « Mot de passe oublié » ou par une inscription normale`.

### Tâche 10 : admin « Contacts & ventes », et écrans existants

**Fichiers :**
- Modify: `server/routes/contactRequests.js` (routes admin)
- Create: `server/tests/contactAdmin.test.js`
- Create: `client/src/pages/admin/ContactsSalesPage.jsx` (+ `.css`)
- Modify: `client/src/services/adminService.js`
- Modify: `client/src/App.jsx` (route `/admin/contacts`), plus la navigation admin (`AdminLayout`)
- Modify: `client/src/pages/admin/DashboardPage.jsx` (les alertes `pendingContacts` et `suspendedFarmers` pointent vers `/admin/contacts`)
- Modify: `client/src/components/ConsumerDashboard.jsx` (libellés des statuts, délai de 72 h)

**Interfaces :**
- Routes, toutes protégées par `protect` + `authorize(['admin'])` :
  - `GET /api/v1/contact-requests/admin/stats` → `getStats()`
  - `GET /api/v1/contact-requests/pending-refunds` → `listToRefund()` (existante, enrichie)
  - `POST /api/v1/contact-requests/:id/mark-refunded` → 409 `'Ce contact n'est pas à rembourser (déjà remboursé ou non échoué).'` si `markRefunded` renvoie `false`, sinon 200, avec un enregistrement d'audit `contact.refund`
  - `POST /api/v1/contact-requests/:sellerId/reactivate` (existante) → enregistrement d'audit `user.unsuspend`
- Libellés client des statuts : `pending` → « En attente du vendeur (72 h) », `responded` → « Contact établi », `expired` → « Sans réponse — remboursement en cours », `refunded` → « Remboursé ».

- [ ] **Étape 1 : test** de la logique de route (gestionnaire extrait en fonction, avec une doublure du dépôt) : `markRefunded` qui renvoie `false` → 409. Deuxième appel sur le même contact → 409.
- [ ] **Étape 2 :** implémenter les routes, puis `npm test` → tout passe.
- [ ] **Étape 3 : page admin, dans le style des onglets existants** (MUI comme `TransactionsPage.jsx`) :
  - une rangée de 5 compteurs ;
  - un tableau « À rembourser » avec produit, acheteur, numéro, montant, vendeur, pénalité, date, une pastille « a répondu en retard » et le bouton « Marquer remboursé », avec confirmation ;
  - un tableau « Vendeurs suspendus » avec la pénalité due et le bouton « Réactiver ».
  - Le tableau défile horizontalement sous 900 px, comme `TransactionsPage`.
- [ ] **Étape 4 :** `cd client && npm run lint && npm run build` → aucune nouvelle erreur, et aucune mention « Program Files » dans le bundle s'il est construit pour la production.
- [ ] **Étape 5 :** commit `feat(admin): onglet Contacts & ventes (remboursements, vendeurs suspendus, ventes)`.

### Tâche 11 : déploiement et vérification de bout en bout

**Fichiers :**
- Modify: `CLAUDE.md` (flux de paiement de contact, délai de 72 h, pénalité de 110 %, relais WhatsApp, compte léger)

- [ ] **Étape 1 :** `npm test` et `cd client && npm run lint` → tout passe.
- [ ] **Étape 2 :** déployer selon `CLAUDE.md` : sauvegarde `/root/backup-avant-contact-chat-*.tgz`, build client avec `MSYS_NO_PATHCONV=1 VITE_API_BASE_URL=/api/v1`, backend via `git archive`, `npm ci --omit=dev`, `pm2 restart`. Ne jamais toucher `/var/www/agriexchange/.wwebjs_auth`.
- [ ] **Étape 3 :** au démarrage, vérifier dans les logs :
  - les colonnes et la table `whatsapp_relay_links` ont été créées ;
  - `uq_cr_payment` existe ;
  - « WhatsApp VivriMarket connecté ».
- [ ] **Étape 4 : essai réel, avec accord de l'utilisateur.** CinetPay étant bloqué, simuler un paiement :
  - insérer une ligne `product_payments` à l'état `paid`, pour un produit de test appartenant à un vendeur de test (numéro de l'utilisateur), avec comme acheteur un deuxième numéro de l'utilisateur ;
  - appeler `openContactFromPayment` avec un script ponctuel sur le serveur ;
  - vérifier : message reçu sur le WhatsApp du vendeur ; réponse WhatsApp → visible dans la conversation de la plateforme, côté acheteur ; statut `responded`.
  - Supprimer ensuite les données de test.
- [ ] **Étape 5 :** commit de la doc, puis push.
