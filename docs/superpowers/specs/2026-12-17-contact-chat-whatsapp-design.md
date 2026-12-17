# Contact payé → conversation client ↔ vendeur relayée par WhatsApp

Date : 2026-12-17 — statut : à valider

## Pourquoi

Aujourd'hui, un acheteur paie 150 FCFA (consommateur connecté) ou 300 FCFA (visiteur) pour voir les coordonnées d'un vendeur. Ensuite tout se passe hors plateforme : VivriMarket ne sait pas si l'échange a eu lieu et ne peut pas compter de vente.

On veut que chaque contact payé ouvre une **conversation sur la plateforme** entre l'acheteur et le vendeur. Cette conversation est **relayée par WhatsApp dans les deux sens**, parce que c'est là que les gens répondent. La plateforme constate **automatiquement** que le contact est établi : c'est alors une **vente**. Si le vendeur ne répond pas, l'acheteur est remboursé par l'admin et le vendeur reçoit une **pénalité de 110 %** du montant payé.

## Objectifs

- Après un paiement de contact confirmé, une conversation acheteur ↔ vendeur existe sur la plateforme, avec un premier message automatique.
- Chaque message de cette conversation est aussi envoyé sur le WhatsApp du destinataire, depuis le numéro VivriMarket.
- Une réponse WhatsApp de l'un ou l'autre revient dans la conversation de la plateforme, puis repart vers l'autre partie (sur la plateforme et sur WhatsApp).
- Le **premier message du vendeur** dans les 72 h, sur la plateforme ou sur WhatsApp, rend le contact « établi » : c'est une vente.
- Sans message du vendeur dans les 72 h, le contact est en échec : le vendeur est suspendu, une pénalité de `ceil(montant × 1,10)` lui est ajoutée, et le remboursement apparaît chez l'admin.
- Un visiteur sans compte reçoit un **compte léger**, créé à partir du numéro saisi au paiement.

## Hors périmètre

- API officielle WhatsApp Business (Meta). Le module d'envoi est isolé pour pouvoir y passer plus tard.
- Remboursement automatique : CinetPay n'offre pas de remboursement par API. L'admin rembourse en Mobile Money hors plateforme, puis le marque comme fait.
- Médias (photos, vocaux) relayés : la v1 ne relaie que le texte.
- Relais WhatsApp des conversations qui ne viennent pas d'un contact payé : elles restent purement sur la plateforme.

## À éviter absolument

- Pénaliser un vendeur qui a répondu, par exemple parce que sa réponse WhatsApp n'a pas été rattachée. Toute réponse d'un vendeur qui a un contact en attente doit compter.
- Relayer un message vers la mauvaise conversation ou la mauvaise personne. C'est une fuite de données.
- Créer deux conversations, ou deux pénalités, pour un même paiement (le webhook et `/check` arrivent tous les deux).
- Exposer le numéro de l'un à l'autre via le relais. Les coordonnées restent débloquées comme aujourd'hui par le paiement, mais le relais lui-même ne doit rien ajouter.

## Contraintes relevées dans le code

- `users.email` est `NOT NULL UNIQUE`, `users.mot_de_passe` est `NOT NULL` et `users.contact` est `UNIQUE`.
- `messages` relie deux utilisateurs (avec `product_id` en option). La page Messages regroupe les messages par interlocuteur.
- La demande de contact est créée aujourd'hui dans `GET /product-payments/:id/check`, seulement quand le client revient sur la page. Le webhook ne fait que `markAsPaid`.
- Pour un consommateur connecté, le client n'envoie pas `customer_phone` (`ProductDetail.jsx`, ligne 251).
- Une application mobile appelle `/check` avec un jeton Bearer : la forme de la réponse doit rester compatible.
- WhatsApp passe par whatsapp-web.js, un seul numéro (+212 779 440 961), avec `client.on('message')` déjà branché sur `handleVendorReply` (le « OUI »).
- Envois sortants : WhatsApp peut bannir un numéro qui envoie beaucoup, trop vite. Il faut donc espacer les envois.

## Approches envisagées

1. **WhatsApp actuel (whatsapp-web.js) comme passerelle** : gratuit et disponible tout de suite. Une réponse est rattachée à sa conversation par la citation WhatsApp, sinon par la conversation la plus récente. Risques : méthode non officielle, possible bannissement si le volume augmente, et le téléphone doit rester connecté. **Retenue.**
2. **API WhatsApp Business (Meta)** : officielle et fiable, mais vérification de l'entreprise longue, messages types à faire valider et coût par conversation. Écartée pour l'instant. Le relais sera écrit derrière une petite interface pour pouvoir y basculer.
3. **Chat sur la plateforme avec seulement des notifications WhatsApp** : écartée, car elle ne récupère pas les réponses WhatsApp.

Pour les visiteurs, le choix retenu est le **compte léger automatique** : pas de connexion obligatoire avant de payer.

## Conception

### Données (colonnes ajoutées via `server/utils/dbMigrations.js`)

- `product_payments.buyer_user_id CHAR(36) NULL` : l'acheteur connecté au moment du paiement.
- `product_payments.buyer_name VARCHAR(100) NULL` : le nom saisi par le visiteur.
- `users.compte_leger TINYINT(1) NOT NULL DEFAULT 0`.
- `contact_requests` :
  - `buyer_id CHAR(36) NULL`
  - `amount INT NULL`
  - `penalty_amount INT NULL`
  - `established_via ENUM('platform','whatsapp') NULL`

  Les statuts existants sont réutilisés : `pending` (en attente), `responded` (établi, donc vente), `expired` (échec, remboursement à faire) et `refunded`.
- Nouvelle table `whatsapp_relay_links` :
  - `wa_message_id VARCHAR(128) PK`
  - `contact_request_id CHAR(36)`
  - `recipient_user_id CHAR(36)`
  - `created_at`

  Elle note quel message WhatsApp sortant appartient à quelle conversation, pour rattacher les réponses faites avec « Répondre ».

### 1. Paiement (`productPayments.js`)

- `initiate` enregistre `buyer_user_id` si le jeton est valide. Pour un visiteur, le **numéro WhatsApp devient obligatoire** (validation côté serveur), et le nom est enregistré.
- Le client envoie aussi le numéro du consommateur connecté (`user.contact`), pour que l'ancien code continue de marcher.

### 2. Ouverture du contact : une seule fonction, sans doublon

`openContactFromPayment(txId)` dans `server/services/contactService.js` est appelée par le **webhook** (quand le paiement est accepté) **et** par `/check`. Elle :

1. Pose un verrou en insérant `contact_requests` avec un index `UNIQUE(payment_id)`, à ajouter. Si la ligne existe déjà, elle s'arrête.
2. Détermine l'acheteur : `buyer_user_id`, sinon le compte qui a ce `contact` normalisé, sinon un **compte léger** :
   - `role = consommateur`, `compte_leger = 1`, `is_verified = 0`
   - nom : celui saisi, sinon « Client ••61 » (les deux derniers chiffres du numéro)
   - `email = <chiffres>@compte-leger.invalid` (domaine réservé, jamais délivrable)
   - `mot_de_passe` = empreinte bcrypt d'un secret aléatoire jeté aussitôt
3. Enregistre `amount` et `buyer_id`, avec une échéance à +72 h. Le délai passe de 24 h à **72 h** (décision du 2026-12-17) : `createContactRequest` et tous les textes qui annoncent « 24 heures » (messages à l'acheteur et au vendeur, avis de suspension, pages client) sont mis à jour.
4. Crée le premier message, de l'acheteur vers le vendeur, avec `product_id` : « Bonjour, je suis intéressé(e) par *{produit}*. (Contact débloqué via VivriMarket) ».
5. Le message passe par le même chemin d'envoi que les autres (point 3) : il est donc relayé sur le WhatsApp du vendeur, avec les instructions.
6. Envoie à l'acheteur un message WhatsApp de confirmation. Pour un compte léger, il indique que ses messages au vendeur passent par ce fil WhatsApp, et qu'il peut activer son compte avec « Mot de passe oublié ».

Le message actuel « Répondez *OUI* » disparaît : n'importe quel message du vendeur compte.

### 3. Envoi d'un message (plateforme → plateforme + WhatsApp)

Une seule fonction `chatService.send({ senderId, receiverId, texte, produitId, via })` est utilisée par :
- le socket `send_message`,
- `POST /chat/send`,
- le relais entrant WhatsApp.

Elle :
1. Enregistre le message et émet `new_message`, comme aujourd'hui.
2. Cherche le dernier `contact_request` **non remboursé** entre ces deux personnes. S'il n'y en a pas, elle s'arrête : pas de relais.
3. Si l'expéditeur est le vendeur et que le contact est `pending`, le contact passe en `responded`, avec `responded_at` et `established_via = via`. L'acheteur est notifié que le vendeur a répondu.
4. Envoie au destinataire, sur WhatsApp, `*VivriMarket · {produit}* — {prénom expéditeur} :\n{texte}\n\n_Répondez à ce message pour lui répondre._` Elle enregistre ensuite l'identifiant du message WhatsApp dans `whatsapp_relay_links`. Quand le message vient lui-même de WhatsApp (`via = whatsapp`), elle ne le renvoie pas à son expéditeur.

Les envois WhatsApp passent par une **file** : un envoi à la fois, au moins 1,5 s d'écart, 3 essais. Un échec WhatsApp ne fait jamais échouer l'envoi sur la plateforme.

### 4. Réception WhatsApp (`whatsappClient` → `chatRelay.handleIncoming`)

Elle remplace `handleVendorReply` (le « OUI ») :

1. Ignore les messages de groupes, les statuts, ses propres messages, et ce qui n'est pas du texte. Pour un média, elle répond : « Seuls les messages texte sont transmis sur VivriMarket. »
2. Identifie l'utilisateur par le numéro normalisé (`users.contact`). Numéro inconnu : rien ne se passe.
3. Retrouve la conversation :
   - si le message cite un message relayé, elle prend `whatsapp_relay_links[quoted.id]`, à condition que `recipient_user_id` soit bien cet utilisateur ;
   - sinon, elle prend son `contact_request` non remboursé le plus récent (comme acheteur ou vendeur).
   - Aucune conversation : rien ne se passe.
4. Appelle `chatService.send({ senderId: lui, receiverId: l'autre, via: 'whatsapp' })`, qui gère aussi le passage en « établi ».
5. Tronque le texte à 2 000 caractères.

Limite connue : les messages WhatsApp reçus **pendant une déconnexion** de la passerelle ne sont pas récupérés, car whatsapp-web.js ne rejoue pas les messages manqués au redémarrage. C'est pourquoi la tâche d'expiration ci-dessous vérifie aussi si le vendeur a écrit sur la plateforme.

### 5. Expiration (tâche horaire existante, `contactRequests.js`)

Pour chaque contact `pending` dont l'échéance est passée :
1. **Revérifie** qu'aucun message du vendeur vers l'acheteur n'existe depuis `created_at`. S'il y en a un, le contact passe en `responded` et rien d'autre ne se passe : c'est le filet de sécurité de « à éviter absolument ».
2. Sinon, dans une transaction :
   - `status = expired`
   - `penalty_amount = ceil(amount × 1,1)` : 165 FCFA pour un contact à 150, 330 FCFA pour un contact à 300
   - `users.penalty_amount += …`, `suspended = 1`
3. Notifie le vendeur avec le montant réel, et l'acheteur (« vous serez remboursé de X FCFA »). Le texte actuel dit à tort « l'acheteur a été remboursé ».

### 6. Admin : nouvel onglet « Contacts & ventes »

- Compteurs : contacts établis (= ventes), en attente, en échec à rembourser, remboursés, chiffre d'affaires des contacts établis.
- Liste « À rembourser » : produit, acheteur (nom et numéro), montant, vendeur, pénalité, date. Bouton **« Marquer remboursé »**, après un remboursement Mobile Money fait à la main, enregistré dans le journal d'audit.
- Liste des vendeurs suspendus avec leur pénalité due. Bouton **« Réactiver »** (route existante), enregistré dans le journal d'audit.
- Écrans existants à aligner : l'alerte du tableau de bord admin (`DashboardPage.jsx` : `pendingContacts`, `suspendedFarmers`) renvoie vers ce nouvel onglet. Les états affichés au consommateur (`ConsumerDashboard.jsx` : en attente, établi, en échec, remboursé) suivent les nouveaux statuts, et le délai affiché passe à 72 h.
- Les routes API existent déjà en partie (`/contact-requests/pending-refunds`, `mark-refunded`, `reactivate`). Il faut les compléter avec des statistiques et des vérifications d'état : ne pas rembourser deux fois, rembourser seulement un contact `expired`.

### 7. Compte léger : activation

- « Mot de passe oublié » par numéro fonctionne déjà, avec un OTP WhatsApp. À la réinitialisation, mettre `compte_leger = 0` et `is_verified = 1`.
- Un compte léger ne peut pas se connecter avant activation : son mot de passe est inconnu, donc rien à faire de plus.
- Si ce numéro s'inscrit ensuite normalement, l'inscription doit **reprendre le compte léger** (même logique que la reprise d'inscription abandonnée existante), et non échouer sur « numéro déjà utilisé ».

## Choix faits par Claude (à vérifier)

- « Établi » = le **premier message du vendeur**, et pas un échange dans les deux sens. Le premier message automatique vient de l'acheteur, donc le vendeur a toujours quelque chose à quoi répondre.
- Pénalité arrondie au franc supérieur, et toujours suspension jusqu'à ce que l'admin réactive le vendeur après paiement de la pénalité.
- Messages relayés **toujours sur WhatsApp**, même si le destinataire est en ligne sur la plateforme (c'est ta demande, et ça garde un fil complet sur WhatsApp).
- Le nom affiché dans les messages relayés est le prénom ou le nom de la ferme, **jamais le numéro**.
- Le texte seulement en v1.
- Si l'acheteur a plusieurs contacts en attente avec le même vendeur (plusieurs produits), un message du vendeur les rend **tous** établis.
- Une réponse du vendeur **après** les 72 h n'annule ni la suspension ni la pénalité. Elle est relayée normalement, et l'admin voit dans la liste « À rembourser » que le vendeur a répondu en retard, pour décider en connaissance de cause.
- On refuse de payer pour débloquer son propre produit (acheteur = vendeur).
- Les numéros sont comparés sous forme normalisée : chiffres seuls, avec indicatif.

## Laissé au développeur

- Noms exacts des fichiers et fonctions, forme des réponses de l'API admin, mise en page de l'onglet admin (dans le style des onglets existants).
- Tests : `openContactFromPayment` (sans doublon, compte léger, compte existant), rattachement entrant (citation, plus récent, numéro inconnu, mauvais destinataire), expiration (filet de sécurité, calcul de la pénalité), et routes admin (pas de double remboursement).
