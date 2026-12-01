/**
 * Christmas Party II — backend RSVP (Google Apps Script)
 * ---------------------------------------------------------
 * Ce script transforme une Google Sheet en petite base de données :
 *  - doPost()  → un invité confirme sa présence depuis le site → ajoute une ligne
 *                (refusée si le même prénom + nom existe déjà), ou supprime
 *                une ligne depuis l'admin (protégé par ADMIN_KEY). Sert aussi à
 *                envoyer les e-mails : annonces groupées depuis l'admin (protégé
 *                par ADMIN_KEY) et notifications "nouveau message" Secret Santa
 *                déclenchées par l'espace invité (pas de clé, texte toujours fixe).
 *              Sert enfin à cocher depuis l'admin les invités qui ont payé
 *              leurs 40 € (colonne "Payé", protégé par ADMIN_KEY).
 *  - doGet()   → le tableau de bord admin lit toutes les lignes (protégé par ADMIN_KEY)
 *
 * INSTALLATION (5 minutes) :
 *  1. Allez sur https://sheets.google.com et créez une Google Sheet vide.
 *     Nommez-la par exemple "RSVP Christmas Party II".
 *  2. Menu Extensions > Apps Script.
 *  3. Supprimez le code par défaut (myFunction...) et collez TOUT ce fichier à la place.
 *  4. Paramètres du projet (roue dentée) > Propriétés du script > Ajouter :
 *     propriété "ADMIN_KEY", valeur = un mot de passe à vous (c'est ce mot de
 *     passe qui protège le tableau de bord admin, gardez-le secret). Il reste
 *     en place même quand vous recollez une nouvelle version de ce code.
 *  5. Cliquez sur "Déployer" (bouton bleu en haut à droite) > "Nouveau déploiement".
 *     - Cliquez sur la roue dentée à côté de "Sélectionner le type" > "Application Web".
 *     - Description : ce que vous voulez.
 *     - Exécuter en tant que : "Moi".
 *     - Qui a accès : "Tout le monde".
 *     - Cliquez sur "Déployer", puis autorisez l'accès (c'est votre propre script).
 *  6. Copiez l'URL qui se termine par "/exec" — c'est votre APPS_SCRIPT_URL.
 *     Collez-la dans index.html ET admin.html (voir README.md).
 *
 * Si vous modifiez ce script plus tard, il faut recréer un déploiement
 * ("Gérer les déploiements" > crayon > "Nouvelle version") pour que les
 * changements soient pris en compte par l'URL déjà distribuée.
 */

var SHEET_NAME = 'RSVP';
var ACCOUNT_SHEET_NAME = 'Comptes'; // e-mails des espaces invités déjà créés
var PAIR_SHEET_NAME = 'PairEmails'; // table cachée : jamais exposée à un invité
// The real key is stored in the Apps Script project properties (Project
// settings > Script properties > ADMIN_KEY), never in this file: pasting a new
// version of the code no longer erases it.
var ADMIN_KEY = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY') || 'CHANGE_ME';
var MEMBER_URL = 'https://puremax-lab.github.io/RSVP/member.html';
var FIREBASE_PROJECT_ID = 'christmas-party-ii';

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    var sheet = getSheet_();

    // Suppression d'une ligne depuis l'admin (protégée par ADMIN_KEY)
    if (data.action === 'delete') {
      if (data.key !== ADMIN_KEY) return jsonOut_({ ok: false, error: 'unauthorized' });
      return jsonOut_(deleteRow_(sheet, data.date));
    }

    // Suivi manuel du paiement des 40 € depuis l'admin (protégé par ADMIN_KEY).
    // status: 'paid' | 'partial' | 'none' (older clients send paid: true/false).
    if (data.action === 'setPaid') {
      if (data.key !== ADMIN_KEY) return jsonOut_({ ok: false, error: 'unauthorized' });
      var status = data.status || (data.paid === true ? 'paid' : 'none');
      return jsonOut_(setPaid_(sheet, data.date, status, data.amount));
    }

    // Event details shown on the invitation (date, time, place, theme),
    // edited from the admin (protected by ADMIN_KEY).
    if (data.action === 'setEvent') {
      if (data.key !== ADMIN_KEY) return jsonOut_({ ok: false, error: 'unauthorized' });
      return jsonOut_(setEvent_(data.event));
    }

    // Sign-in link for the guest space, sent from this Gmail account instead
    // of Firebase's shared address (often filtered by Yahoo or Hotmail).
    // Public, but only for registered e-mails and at most once a minute.
    if (data.action === 'sendLoginLink') {
      return jsonOut_(sendLoginLink_(data.email));
    }

    // Envoi d'un e-mail groupé à une liste d'invités (protégé par ADMIN_KEY).
    // Utilisé par l'espace organisateur pour diffuser une annonce par e-mail
    // à tous les invités ayant déjà créé leur compte.
    if (data.action === 'sendUpdate') {
      if (data.key !== ADMIN_KEY) return jsonOut_({ ok: false, error: 'unauthorized' });
      return jsonOut_(sendUpdate_(data.subject, data.body, data.recipients));
    }

    // Enregistrement des emails d'un binôme Secret Santa au moment du tirage
    // (protégé par ADMIN_KEY). Stocké uniquement dans une table cachée côté
    // serveur — jamais renvoyé ni lisible par un invité, pour que le nom et
    // l'email de l'autre personne ne transitent jamais vers le mauvais camp.
    // Liste des e-mails des espaces invités, envoyée par la page admin.
    // Elle permet à un invité qui a déjà un compte de se reconnecter même si
    // sa confirmation dans la feuille n'a pas d'e-mail.
    if (data.action === 'syncAccounts') {
      if (data.key !== ADMIN_KEY) return jsonOut_({ ok: false, error: 'unauthorized' });
      return jsonOut_(syncAccounts_(data.emails));
    }

    if (data.action === 'registerPairEmails') {
      if (data.key !== ADMIN_KEY) return jsonOut_({ ok: false, error: 'unauthorized' });
      return jsonOut_(registerPairEmails_(data.pairs));
    }

    // Notification "nouveau message" envoyée par le site quand quelqu'un écrit
    // à son binôme Secret Santa. Pas de ADMIN_KEY ici (n'importe quel invité
    // connecté peut l'appeler), mais le texte envoyé est toujours le même
    // message générique codé ci-dessous (jamais fourni par l'appelant), et
    // l'email du destinataire est résolu côté serveur à partir de la table
    // cachée — il n'est jamais renvoyé au navigateur de l'appelant.
    if (data.action === 'notifyPairMessage') {
      return jsonOut_(notifyPairMessage_(data.pairId, data.senderEmail));
    }

    var name = String(data.name || '').trim().slice(0, 200);
    if (!name) return jsonOut_({ ok: false, error: 'empty_name' });

    // Un(e) même invité(e) (prénom + nom, insensible à la casse) ne peut
    // pas s'inscrire deux fois. Exception: a confirmation saved before the
    // e-mail field existed has no address yet; answering again with the same
    // name fills it in, so that guest can then open their guest space.
    var existingRow = findRowByName_(sheet, name);
    if (existingRow) {
      var newEmail = String(data.email || '').trim().toLowerCase().slice(0, 200);
      if (newEmail && !String(sheet.getRange(existingRow, 6).getValue() || '').trim()) {
        sheet.getRange(existingRow, 6).setValue(newEmail);
        return jsonOut_({ ok: true, emailAdded: true });
      }
      return jsonOut_({ ok: false, duplicate: true });
    }

    // Email ajouté en 6e colonne (jamais inséré au milieu) pour ne pas décaler
    // les lignes déjà existantes dans la feuille, dont le format d'origine
    // n'avait pas cette colonne.
    sheet.appendRow([
      new Date(),
      name,
      String(data.attending || '').slice(0, 50),
      Number(data.guests) || 1,
      String(data.message || '').slice(0, 1000),
      String(data.email || '').trim().toLowerCase().slice(0, 200)
    ]);
    return jsonOut_({ ok: true });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

// Returns the sheet row number (1-based) of the guest with this name, or 0.
function findRowByName_(sheet, name) {
  var normalized = name.toLowerCase().replace(/\s+/g, ' ').trim();
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var existing = String(values[i][1] || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (existing === normalized) return i + 1;
  }
  return 0;
}

// True when this e-mail has answered the RSVP (used before sending a
// guest-space sign-in link). Only answers yes/no, never returns any data.
function isEmailRegistered_(email) {
  email = String(email || '').trim().toLowerCase();
  if (!email) return false;
  var values = getSheet_().getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][5] || '').trim().toLowerCase() === email) return true;
  }
  var accounts = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ACCOUNT_SHEET_NAME);
  if (accounts) {
    var list = accounts.getDataRange().getValues();
    for (var j = 1; j < list.length; j++) {
      if (String(list[j][0] || '').trim().toLowerCase() === email) return true;
    }
  }
  return false;
}

function deleteRow_(sheet, dateKey) {
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var rowDate = values[i][0] instanceof Date ? values[i][0].toISOString() : String(values[i][0]);
    if (rowDate === dateKey) {
      sheet.deleteRow(i + 1);
      return { ok: true };
    }
  }
  return { ok: false, error: 'not_found' };
}

// Colonne 7 ("Payé") : ajoutée après Email, jamais insérée au milieu, pour
// ne pas décaler les lignes existantes. "Oui" quand le paiement est reçu.
// Column 8 ("Montant payé") holds the amount received for a partial payment.
var PAID_COL = 7;
var AMOUNT_COL = 8;

function setPaid_(sheet, dateKey, status, amount) {
  if (!sheet.getRange(1, PAID_COL).getValue()) sheet.getRange(1, PAID_COL).setValue('Payé');
  if (!sheet.getRange(1, AMOUNT_COL).getValue()) sheet.getRange(1, AMOUNT_COL).setValue('Montant payé');

  var label = status === 'paid' ? 'Oui' : (status === 'partial' ? 'Partiel' : '');
  var value = status === 'partial' ? Math.max(0, Math.round(Number(amount) || 0)) : '';

  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    var rowDate = values[i][0] instanceof Date ? values[i][0].toISOString() : String(values[i][0]);
    if (rowDate === dateKey) {
      sheet.getRange(i + 1, PAID_COL, 1, 2).setValues([[label, value]]);
      return { ok: true };
    }
  }
  return { ok: false, error: 'not_found' };
}

// ---- Event details (sheet "Infos": one row per field) ----
var INFO_SHEET_NAME = 'Infos';
var EVENT_FIELDS = ['date', 'heure', 'lieu', 'theme', 'sousTheme'];

function getInfoSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(INFO_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(INFO_SHEET_NAME);
    sheet.appendRow(['Champ', 'Valeur']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getEvent_() {
  var values = getInfoSheet_().getDataRange().getValues();
  var event = {};
  for (var i = 1; i < values.length; i++) {
    var field = String(values[i][0]);
    if (EVENT_FIELDS.indexOf(field) !== -1) event[field] = formatEventValue_(values[i][1]);
  }
  return event;
}

// Google Sheets turns typed dates/times into Date objects; give them back
// as readable French text ("Samedi 19 décembre 2026", "18h30").
function formatEventValue_(value) {
  if (!(value instanceof Date)) return String(value || '');
  var tz = Session.getScriptTimeZone();
  if (value.getFullYear() < 1901) {
    return Utilities.formatDate(value, tz, "H'h'mm");
  }
  var days = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  var months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août',
                'septembre', 'octobre', 'novembre', 'décembre'];
  var d = new Date(Utilities.formatDate(value, tz, "yyyy-MM-dd'T'12:00:00"));
  return days[d.getDay()] + ' ' + d.getDate() + ' ' + months[d.getMonth()] + ' ' + d.getFullYear();
}

function setEvent_(event) {
  if (!event || typeof event !== 'object') return { ok: false, error: 'empty_event' };
  var sheet = getInfoSheet_();
  var values = sheet.getDataRange().getValues();
  var rowByField = {};
  for (var i = 1; i < values.length; i++) rowByField[String(values[i][0])] = i + 1;

  EVENT_FIELDS.forEach(function (field) {
    if (!(field in event)) return;
    var value = String(event[field] || '').trim().slice(0, 150);
    if (rowByField[field]) {
      sheet.getRange(rowByField[field], 2).setNumberFormat('@').setValue(value);
    } else {
      sheet.appendRow([field, '']);
      rowByField[field] = sheet.getLastRow();
      sheet.getRange(rowByField[field], 2).setNumberFormat('@').setValue(value);
    }
  });
  return { ok: true, event: getEvent_() };
}

function sendUpdate_(subject, body, recipients) {
  subject = String(subject || 'Christmas Party II : mise à jour').trim().slice(0, 150);
  body = String(body || '').trim();
  if (!body) return { ok: false, error: 'empty_body' };

  if (!Array.isArray(recipients)) recipients = [];
  // Nettoyage : emails valides, uniques, en minuscules.
  var seen = {};
  var clean = [];
  recipients.forEach(function (raw) {
    var email = String(raw || '').trim().toLowerCase();
    if (!email || seen[email]) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
    seen[email] = true;
    clean.push(email);
  });
  if (!clean.length) return { ok: false, error: 'no_recipients' };

  var quota = MailApp.getRemainingDailyQuota();
  if (quota <= 0) return { ok: false, error: 'quota_exceeded' };
  if (clean.length > quota) clean = clean.slice(0, quota);

  var sent = [];
  var failed = [];
  clean.forEach(function (email) {
    try {
      MailApp.sendEmail({
        to: email,
        subject: subject,
        body: body,
        name: 'Christmas Party II'
      });
      sent.push(email);
    } catch (err) {
      failed.push(email);
    }
  });

  return { ok: true, sent: sent.length, failed: failed };
}

// Asks Firebase to build the sign-in link (without sending it), then mails it.
// Needs the cloud-platform scope in appsscript.json and this Google account
// to be an owner of the Firebase project.
function sendLoginLink_(email) {
  email = String(email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'bad_email' };
  if (!isEmailRegistered_(email)) return { ok: false, error: 'not_registered' };

  var cache = CacheService.getScriptCache();
  var cacheKey = 'link_' + email;
  if (cache.get(cacheKey)) return { ok: false, error: 'too_soon' };
  if (MailApp.getRemainingDailyQuota() <= 0) return { ok: false, error: 'quota_exceeded' };

  var res = UrlFetchApp.fetch(
    'https://identitytoolkit.googleapis.com/v1/projects/' + FIREBASE_PROJECT_ID + '/accounts:sendOobCode', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
        'X-Goog-User-Project': FIREBASE_PROJECT_ID
      },
      payload: JSON.stringify({
        requestType: 'EMAIL_SIGNIN',
        email: email,
        continueUrl: MEMBER_URL,
        canHandleCodeInApp: true,
        returnOobLink: true
      }),
      muteHttpExceptions: true
    });
  var out = {};
  try { out = JSON.parse(res.getContentText()); } catch (err) {}
  if (res.getResponseCode() !== 200 || !out.oobLink) {
    Logger.log('sendLoginLink_ ' + res.getResponseCode() + ' ' + res.getContentText());
    return { ok: false, error: 'link_failed' };
  }

  var link = out.oobLink;
  MailApp.sendEmail({
    to: email,
    subject: 'Ton lien de connexion : Christmas Party II',
    name: 'Christmas Party II',
    body: 'Bonjour,\n\n' +
      'Voici ton lien pour te connecter à ton espace invité de la Christmas Party II :\n\n' +
      link + '\n\n' +
      "Ouvre-le sur le même téléphone que celui où tu as demandé le lien. " +
      "Si tu n'as rien demandé, tu peux ignorer cet e-mail.\n\n" +
      'À très vite !',
    htmlBody: '<div style="font-family:Georgia,serif;color:#2b2320;line-height:1.6;max-width:480px">' +
      '<p>Bonjour,</p>' +
      '<p>Voici ton lien pour te connecter à ton espace invité de la Christmas Party II :</p>' +
      '<p style="margin:28px 0"><a href="' + link + '" style="background:#5a1a22;color:#f5ead8;' +
      'padding:12px 22px;text-decoration:none;letter-spacing:1px">Me connecter</a></p>' +
      "<p style=\"font-size:14px;color:#6b5f5a\">Ouvre-le sur le même téléphone que celui où tu as demandé le lien. " +
      "Si tu n'as rien demandé, tu peux ignorer cet e-mail.</p>" +
      '<p>À très vite !</p></div>'
  });
  cache.put(cacheKey, '1', 60);
  return { ok: true };
}

// Run by hand once from the editor to grant the new permissions and check
// that Firebase accepts this account: it mails a sign-in link to yourself.
function testerLienConnexion() {
  var moi = Session.getEffectiveUser().getEmail().toLowerCase();
  var res = UrlFetchApp.fetch(
    'https://identitytoolkit.googleapis.com/v1/projects/' + FIREBASE_PROJECT_ID + '/accounts:sendOobCode', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Goog-User-Project': FIREBASE_PROJECT_ID },
      payload: JSON.stringify({ requestType: 'EMAIL_SIGNIN', email: moi, continueUrl: MEMBER_URL, canHandleCodeInApp: true, returnOobLink: true }),
      muteHttpExceptions: true
    });
  Logger.log('Réponse Firebase : ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 300));
}

function getAccountSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(ACCOUNT_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(ACCOUNT_SHEET_NAME);
    sheet.appendRow(['Email']);
    sheet.setFrozenRows(1);
    sheet.hideSheet();
  }
  return sheet;
}

// Remplace la liste par celle envoyée par l'admin (comptes Firebase actuels).
function syncAccounts_(emails) {
  if (!Array.isArray(emails)) return { ok: false, error: 'bad_emails' };
  var seen = {};
  var rows = [];
  emails.forEach(function (e) {
    e = String(e || '').trim().toLowerCase();
    if (e && e.indexOf('@') !== -1 && !seen[e]) { seen[e] = true; rows.push([e]); }
  });
  var sheet = getAccountSheet_();
  if (sheet.getLastRow() > 1) sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).clearContent();
  if (rows.length) sheet.getRange(2, 1, rows.length, 1).setValues(rows);
  return { ok: true, saved: rows.length };
}

function getPairSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(PAIR_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(PAIR_SHEET_NAME);
    sheet.appendRow(['PairId', 'EmailA', 'EmailB']);
    sheet.setFrozenRows(1);
    sheet.hideSheet(); // table technique : pas destinée à être consultée
  }
  return sheet;
}

// Enregistre (ou remplace) les emails de chaque binôme. pairs est un tableau
// de { pairId, emailA, emailB }. Un tirage au sort réécrit toujours tous les
// binômes, donc chaque pairId est mis à jour s'il existe déjà, sinon ajouté.
function registerPairEmails_(pairs) {
  if (!Array.isArray(pairs) || !pairs.length) return { ok: false, error: 'empty_pairs' };

  var sheet = getPairSheet_();
  var values = sheet.getDataRange().getValues();
  var rowByPairId = {};
  for (var i = 1; i < values.length; i++) {
    rowByPairId[String(values[i][0])] = i + 1; // ligne réelle (1-indexée)
  }

  var saved = 0;
  pairs.forEach(function (p) {
    var pairId = String((p && p.pairId) || '').trim();
    var emailA = String((p && p.emailA) || '').trim().toLowerCase();
    var emailB = String((p && p.emailB) || '').trim().toLowerCase();
    if (!pairId || !emailA || !emailB) return;

    var row = rowByPairId[pairId];
    if (row) {
      sheet.getRange(row, 1, 1, 3).setValues([[pairId, emailA, emailB]]);
    } else {
      sheet.appendRow([pairId, emailA, emailB]);
      rowByPairId[pairId] = sheet.getLastRow();
    }
    saved++;
  });

  return { ok: true, saved: saved };
}

function findPairEmails_(pairId) {
  var sheet = getPairSheet_();
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === pairId) {
      return { emailA: String(values[i][1] || '').toLowerCase(), emailB: String(values[i][2] || '').toLowerCase() };
    }
  }
  return null;
}

// Résout le destinataire côté serveur à partir de la table cachée : on
// n'envoie jamais à l'appelant l'email de l'autre personne, seulement un
// accusé de succès/échec.
function notifyPairMessage_(pairId, senderEmail) {
  pairId = String(pairId || '').trim();
  var sender = String(senderEmail || '').trim().toLowerCase();
  if (!pairId || !sender) return { ok: false, error: 'missing_params' };

  var pair = findPairEmails_(pairId);
  if (!pair) return logNotify_(pairId, { ok: false, error: 'unknown_pair' });

  var target = null;
  if (pair.emailA === sender) target = pair.emailB;
  else if (pair.emailB === sender) target = pair.emailA;
  if (!target) return logNotify_(pairId, { ok: false, error: 'sender_mismatch' });

  var quota = MailApp.getRemainingDailyQuota();
  if (quota <= 0) return logNotify_(pairId, { ok: false, error: 'quota_exceeded' });

  try {
    sendNewMessageEmail_(target);
    return logNotify_(pairId, { ok: true });
  } catch (err) {
    return logNotify_(pairId, { ok: false, error: String(err) });
  }
}

function sendNewMessageEmail_(to) {
  MailApp.sendEmail({
    to: to,
    subject: 'Nouveau message - Christmas Party II 🎁',
    body: 'Tu as reçu un nouveau message dans ton espace Secret Santa.\n\n' +
          'Connecte-toi pour le lire : ' + MEMBER_URL,
    name: 'Christmas Party II'
  });
}

// Trace chaque notification dans l'onglet "Exécutions" d'Apps Script, pour
// comprendre après coup pourquoi un e-mail n'est pas parti (jamais d'adresse
// e-mail dans le journal, seulement l'identifiant du fil).
function logNotify_(pairId, result) {
  console.log('notifyPairMessage ' + pairId + ' -> ' + JSON.stringify(result));
  return result;
}

// À lancer à la main depuis l'éditeur : refait tout le chemin d'une vraie
// notification "nouveau message" (binôme retrouvé dans PairEmails, expéditeur
// reconnu, destinataire trouvé), mais envoie l'e-mail au propriétaire du
// script au lieu du vrai destinataire. Fonctionne même après une
// réinitialisation du tirage (PairEmails n'est pas vidé).
function testerNotification() {
  var sheet = getPairSheet_();
  var last = sheet.getLastRow();
  if (last < 2) { Logger.log('Aucun binôme enregistré dans PairEmails.'); return; }
  var row = sheet.getRange(last, 1, 1, 3).getValues()[0];
  var pairId = String(row[0]);
  var sender = String(row[1]).toLowerCase();

  var pair = findPairEmails_(pairId);
  if (!pair) { Logger.log('Échec : binôme introuvable.'); return; }
  var target = pair.emailA === sender ? pair.emailB : (pair.emailB === sender ? pair.emailA : null);
  if (!target) { Logger.log('Échec : expéditeur non reconnu dans le binôme.'); return; }

  var moi = Session.getEffectiveUser().getEmail();
  sendNewMessageEmail_(moi);
  Logger.log('Chemin de notification OK (le vrai destinataire aurait été ' + target + '). ' +
             'E-mail de test envoyé à ' + moi + ' : vérifie ta boîte de réception et tes spams.');
}

function doGet(e) {
  // Public: event details for the invitation and the guest space (no key).
  if (e.parameter.action === 'event') {
    return jsonOut_({ ok: true, event: getEvent_() });
  }

  // Public: has this e-mail confirmed its presence? (yes/no only)
  if (e.parameter.action === 'checkEmail') {
    return jsonOut_({ ok: true, registered: isEmailRegistered_(e.parameter.email) });
  }

  var key = e.parameter.key || '';
  if (key !== ADMIN_KEY) {
    return jsonOut_({ error: 'unauthorized' });
  }
  var sheet = getSheet_();
  var values = sheet.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var row = values[i];
    if (!row[1]) continue; // ligne vide
    out.push({
      date: row[0] instanceof Date ? row[0].toISOString() : String(row[0]),
      name: row[1],
      attending: row[2],
      guests: row[3],
      message: row[4],
      email: row[5] || '',
      paid: row[PAID_COL - 1] === 'Oui' || row[PAID_COL - 1] === true,
      payStatus: row[PAID_COL - 1] === 'Oui' || row[PAID_COL - 1] === true ? 'paid'
               : (row[PAID_COL - 1] === 'Partiel' ? 'partial' : 'none'),
      paidAmount: Number(row[AMOUNT_COL - 1]) || 0
    });
  }
  return jsonOut_(out);
}

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(['Date', 'Nom', 'Présence', 'Invités', 'Message', 'Email', 'Payé', 'Montant payé']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

// À lancer à la main depuis l'éditeur Apps Script (menu déroulant des
// fonctions > testerEnvoiEmail > Exécuter) : envoie un e-mail de test au
// propriétaire du script uniquement, pour vérifier que l'envoi est autorisé
// et voir le quota d'e-mails restant pour aujourd'hui. Jamais appelé par le site.
function testerEnvoiEmail() {
  var moi = Session.getEffectiveUser().getEmail();
  MailApp.sendEmail({
    to: moi,
    subject: 'Test - Christmas Party II',
    body: "Si tu reçois cet e-mail, les annonces et les notifications Secret Santa peuvent partir.",
    name: 'Christmas Party II'
  });
  Logger.log('E-mail de test envoyé à ' + moi + '. Quota restant aujourd\'hui : ' + MailApp.getRemainingDailyQuota());
}

// One-off, run by hand from the Apps Script editor (separerBernieEtJV > Run):
// splits the shared "Bernie ... JV" confirmation into two rows. Bernie keeps
// the original row (and its payment status); JV gets a new row with his own
// e-mail and the same answer. Safe to run twice: it stops if JV already exists.
function separerBernieEtJV() {
  var JV_EMAIL = 'jeanverdier.kiala@gmail.com';
  var sheet = getSheet_();
  var values = sheet.getDataRange().getValues();

  for (var j = 1; j < values.length; j++) {
    if (String(values[j][5] || '').toLowerCase() === JV_EMAIL) {
      Logger.log('Déjà fait : une confirmation existe déjà pour ' + JV_EMAIL + ' (ligne ' + (j + 1) + ').');
      return;
    }
  }

  for (var i = 1; i < values.length; i++) {
    var name = String(values[i][1] || '');
    var lower = name.toLowerCase();
    if (lower.indexOf('bernie') === -1 || lower.indexOf('jv') === -1) continue;

    var parts = name.split(/\s*(?:&|\+|,|\/|\bet\b|\band\b)\s*/i).filter(function (p) { return p; });
    var bernie = parts.filter(function (p) { return /bernie/i.test(p); })[0] || parts[0];
    var jv = parts.filter(function (p) { return /jv/i.test(p); })[0] || 'JV';

    var rowDate = values[i][0] instanceof Date ? values[i][0] : new Date();
    sheet.getRange(i + 1, 2).setValue(bernie);
    sheet.getRange(i + 1, 4).setValue(1);
    // +1 second: the date is the row's identifier in the admin (payment, delete).
    sheet.appendRow([new Date(rowDate.getTime() + 1000), jv, values[i][2], 1, '', JV_EMAIL]);

    Logger.log('Ligne ' + (i + 1) + ' "' + name + '" séparée en "' + bernie + '" et "' + jv + '" (' + JV_EMAIL + ').');
    return;
  }
  Logger.log('Aucune confirmation contenant à la fois "Bernie" et "JV" trouvée.');
}

// ---------------------------------------------------------------------------
// One-off, run by hand from the editor (ajouterBinome > Run) after filling
// in the two e-mails. Adds two late Secret Santa participants as their own
// pair (each one gives to the other) without touching the draw already done.
// The first person must already have a guest space; the second one gets her
// account and space created here. Safe to run twice.
function ajouterBinome() {
  var EMAIL_A = '';   // existing guest space
  var EMAIL_B = '';   // space created here
  var NAME_B = '';    // name shown for the second person
  if (!EMAIL_A || !EMAIL_B || !NAME_B) { Logger.log('Remplis EMAIL_A, EMAIL_B et NAME_B.'); return; }
  ajouterBinomeAPart_(EMAIL_A.trim().toLowerCase(), EMAIL_B.trim().toLowerCase(), NAME_B.trim());
}

function adminFetch_(url, method, body) {
  var res = UrlFetchApp.fetch(url, {
    method: method,
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Goog-User-Project': FIREBASE_PROJECT_ID },
    payload: body ? JSON.stringify(body) : undefined,
    muteHttpExceptions: true
  });
  var out = {};
  try { out = JSON.parse(res.getContentText() || '{}'); } catch (err) {}
  return { code: res.getResponseCode(), data: out, text: res.getContentText() };
}

var AUTH_API_ = 'https://identitytoolkit.googleapis.com/v1/projects/' + FIREBASE_PROJECT_ID;
var DOCS_API_ = 'https://firestore.googleapis.com/v1/projects/' + FIREBASE_PROJECT_ID + '/databases/(default)/documents';

function findAuthUid_(email) {
  var r = adminFetch_(AUTH_API_ + '/accounts:lookup', 'post', { email: [email] });
  return (r.data.users && r.data.users[0] && r.data.users[0].localId) || null;
}

function createAuthUser_(email) {
  var uid = findAuthUid_(email);
  if (uid) return uid;
  var r = adminFetch_(AUTH_API_ + '/accounts', 'post', { email: email, emailVerified: true });
  if (r.code !== 200) throw new Error('Création du compte impossible : ' + r.text.slice(0, 300));
  return r.data.localId;
}

function getGuestDoc_(uid) {
  var r = adminFetch_(DOCS_API_ + '/guests/' + uid, 'get');
  return r.code === 200 ? (r.data.fields || {}) : null;
}

function patchGuestDoc_(uid, fields) {
  var mask = Object.keys(fields).map(function (k) { return 'updateMask.fieldPaths=' + k; }).join('&');
  var r = adminFetch_(DOCS_API_ + '/guests/' + uid + '?' + mask, 'patch', { fields: fields });
  if (r.code !== 200) throw new Error('Mise à jour de ' + uid + ' impossible : ' + r.text.slice(0, 300));
}

// The id of the current draw, read from any guest who already has a pair.
function currentDrawId_() {
  var pageToken = '';
  do {
    var r = adminFetch_(DOCS_API_ + '/guests?pageSize=300' + (pageToken ? '&pageToken=' + pageToken : ''), 'get');
    var docs = r.data.documents || [];
    for (var i = 0; i < docs.length; i++) {
      var t = docs[i].fields && docs[i].fields.givingThreadId && docs[i].fields.givingThreadId.stringValue;
      if (t && t.split('_').length === 3) return t.split('_')[2];
    }
    pageToken = r.data.nextPageToken || '';
  } while (pageToken);
  return Date.now().toString(36);
}

function ajouterBinomeAPart_(emailA, emailB, nameB) {
  var uidA = findAuthUid_(emailA);
  if (!uidA) { Logger.log('Aucun compte trouvé pour ' + emailA + '.'); return; }
  var docA = getGuestDoc_(uidA);
  if (!docA) { Logger.log(emailA + " n'a pas encore d'espace invité."); return; }
  if (docA.santaForUid) { Logger.log(emailA + ' a déjà un binôme : rien à faire.'); return; }

  var uidB = createAuthUser_(emailB);
  var docB = getGuestDoc_(uidB);
  if (docB && docB.santaForUid) { Logger.log(emailB + ' a déjà un binôme : rien à faire.'); return; }
  if (!docB) {
    patchGuestDoc_(uidB, {
      name: { stringValue: nameB },
      email: { stringValue: emailB },
      createdAt: { timestampValue: new Date().toISOString() },
      wantsSanta: { booleanValue: true },
      onboarded: { booleanValue: true }
    });
  }

  var drawId = currentDrawId_();
  var aToB = uidA + '_' + uidB + '_' + drawId;
  var bToA = uidB + '_' + uidA + '_' + drawId;
  patchGuestDoc_(uidA, {
    wantsSanta: { booleanValue: true },
    santaForUid: { stringValue: uidB },
    givingThreadId: { stringValue: aToB },
    receivingThreadId: { stringValue: bToA }
  });
  patchGuestDoc_(uidB, {
    wantsSanta: { booleanValue: true },
    santaForUid: { stringValue: uidA },
    givingThreadId: { stringValue: bToA },
    receivingThreadId: { stringValue: aToB }
  });

  registerPairEmails_([
    { pairId: aToB, emailA: emailA, emailB: emailB },
    { pairId: bToA, emailA: emailB, emailB: emailA }
  ]);
  getAccountSheet_().appendRow([emailB]);

  Logger.log('Binôme créé : ' + emailA + ' et ' + emailB + ' s\'offrent un cadeau l\'une à l\'autre (tirage ' + drawId + ').');
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
