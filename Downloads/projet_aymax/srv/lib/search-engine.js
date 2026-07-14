/**
 * Recherche intelligente multi-entités PO
 * — scoring par pertinence, mots-clés métier (erreur, timeout, certificat…)
 */

const cds = require('@sap/cds');
const { SELECT } = cds.ql;

const KEYWORD_HINTS = {
  erreur: { status: 'ERROR', boost: 45 },
  error: { status: 'ERROR', boost: 45 },
  echec: { status: 'ERROR', boost: 40 },
  fail: { status: 'ERROR', boost: 40 },
  timeout: { text: 'timeout', boost: 50 },
  certificat: { types: ['CERTIFICATE'], boost: 35 },
  certificate: { types: ['CERTIFICATE'], boost: 35 },
  ssl: { types: ['CERTIFICATE'], text: 'ssl', boost: 40 },
  tls: { types: ['CERTIFICATE'], text: 'tls', boost: 40 },
  incident: { types: ['INCIDENT'], boost: 35 },
  canal: { types: ['CHANNEL'], boost: 30 },
  channel: { types: ['CHANNEL'], boost: 30 },
  interface: { types: ['INTERFACE'], boost: 30 },
  message: { types: ['MESSAGE'], boost: 30 },
  idoc: { text: 'IDOC', types: ['CHANNEL'], boost: 40 },
  soap: { text: 'SOAP', types: ['CHANNEL'], boost: 40 },
  rest: { text: 'REST', types: ['CHANNEL'], boost: 35 },
  planifie: { status: 'SCHEDULED', boost: 40 },
  scheduled: { status: 'SCHEDULED', boost: 40 },
  succes: { status: 'SUCCESSFUL', boost: 40 },
  successful: { status: 'SUCCESSFUL', boost: 40 },
};

function normalize(q) {
  return (q || '').trim().toLowerCase();
}

function scoreMatch(text, query) {
  if (!text || !query) return 0;
  const t = String(text).toLowerCase();
  const q = query.toLowerCase();
  if (t === q) return 100;
  if (t.startsWith(q)) return 85;
  if (t.includes(q)) return 70;
  return 0;
}

function parseQuery(raw) {
  const q = normalize(raw);
  const tokens = q.split(/\s+/).filter(Boolean);
  let statusHint = null;
  let textHint = null;
  const typeHints = new Set();
  let keywordBoost = 0;

  for (const token of tokens) {
    const hint = KEYWORD_HINTS[token];
    if (!hint) continue;
    if (hint.status) statusHint = hint.status;
    if (hint.text) textHint = hint.text;
    if (hint.types) hint.types.forEach(t => typeHints.add(t));
    keywordBoost = Math.max(keywordBoost, hint.boost || 0);
  }

  const searchText = tokens.filter(t => !KEYWORD_HINTS[t]).join(' ') || q;
  return { q, searchText, statusHint, textHint, typeHints, keywordBoost };
}

function textMatchesHint(text, hint) {
  if (!text || !hint) return false;
  const hay = String(text).toLowerCase();
  const needle = hint.toLowerCase();
  if (hay.includes(needle)) return true;
  if (needle === 'timeout') {
    return hay.includes('timed out') || hay.includes('time out');
  }
  return false;
}

function upsertResult(map, item) {
  const key = `${item.entityType}:${item.entityId}`;
  const existing = map.get(key);
  if (!existing || item.score > existing.score) {
    map.set(key, item);
  }
}

async function search(rawQuery) {
  const { q, searchText, statusHint, textHint, typeHints, keywordBoost } = parseQuery(rawQuery);
  if (q.length < 2) {
    return { results: [], total: 0, query: rawQuery || '' };
  }

  const db = await cds.connect.to('db');
  const resultMap = new Map();

  const [interfaces, messages, channels, incidents, certificates] = await Promise.all([
    db.run(SELECT.from('monitoring.Interfaces')),
    db.run(SELECT.from('monitoring.Messages')),
    db.run(SELECT.from('monitoring.Channels')),
    db.run(SELECT.from('monitoring.Incidents')),
    db.run(SELECT.from('monitoring.Certificates')),
  ]);

  for (const i of interfaces) {
    let score = Math.max(
      scoreMatch(i.name, searchText),
      scoreMatch(i.senderComponent, searchText),
      scoreMatch(i.receiverComponent, searchText),
      scoreMatch(i.namespace, searchText)
    );
    if (statusHint && i.status === statusHint) score += keywordBoost;
    if (typeHints.has('INTERFACE') && score < 30) score = 30;
    if (score > 0) {
      upsertResult(resultMap, {
        entityType: 'INTERFACE',
        entityId: i.ID,
        title: i.name,
        subtitle: `${i.senderComponent} → ${i.receiverComponent}`,
        detail: `Statut ${i.status} · Erreurs 24h ${i.errorRate24h ?? 0} %`,
        score: score + keywordBoost * 0.1,
      });
    }
  }

  for (const m of messages) {
    let score = Math.max(
      scoreMatch(m.messageId, searchText),
      scoreMatch(m.senderComponent, searchText),
      scoreMatch(m.receiverComponent, searchText),
      scoreMatch(m.errorText, searchText),
      scoreMatch(m.errorCategory, searchText)
    );
    if (textHint && textMatchesHint(m.errorText, textHint)) {
      score += keywordBoost;
    }
    if (statusHint && m.status === statusHint) score += keywordBoost;
    if (typeHints.has('MESSAGE') && score < 25) score = 25;
    if (score > 0) {
      upsertResult(resultMap, {
        entityType: 'MESSAGE',
        entityId: m.ID,
        title: m.messageId,
        subtitle: `${m.senderComponent} → ${m.receiverComponent}`,
        detail: m.status === 'ERROR' ? (m.errorText || 'Message en erreur') : `Statut ${m.status}`,
        score,
      });
    }
  }

  for (const c of channels) {
    let score = Math.max(
      scoreMatch(c.channelId, searchText),
      scoreMatch(c.component, searchText),
      scoreMatch(c.adapterType, searchText),
      scoreMatch(c.lastError, searchText)
    );
    if (textHint && (
      textMatchesHint(c.adapterType, textHint)
      || textMatchesHint(c.lastError, textHint)
    )) {
      score += keywordBoost;
    }
    if (statusHint === 'ERROR' && c.state === 'ERROR') score += keywordBoost;
    if (typeHints.has('CHANNEL') && score < 25) score = 25;
    if (score > 0) {
      upsertResult(resultMap, {
        entityType: 'CHANNEL',
        entityId: c.ID,
        title: c.channelId,
        subtitle: `${c.adapterType} · ${c.direction}`,
        detail: `État ${c.state}${c.lastError ? ' — ' + c.lastError.slice(0, 80) : ''}`,
        score,
      });
    }
  }

  for (const inc of incidents) {
    let score = Math.max(
      scoreMatch(inc.title, searchText),
      scoreMatch(inc.description, searchText)
    );
    if (statusHint === 'ERROR' && ['OPEN', 'IN_PROGRESS'].includes(inc.status)) score += 30;
    if (typeHints.has('INCIDENT') && score < 25) score = 25;
    if (score > 0) {
      upsertResult(resultMap, {
        entityType: 'INCIDENT',
        entityId: inc.ID,
        title: inc.title,
        subtitle: `${inc.severity} · ${inc.status}`,
        detail: (inc.description || '').slice(0, 120),
        score,
      });
    }
  }

  for (const cert of certificates) {
    let score = Math.max(
      scoreMatch(cert.alias, searchText),
      scoreMatch(cert.subjectDN, searchText),
      scoreMatch(cert.issuerDN, searchText)
    );
    if (typeHints.has('CERTIFICATE') && score < 25) score = 25;
    if (score > 0) {
      upsertResult(resultMap, {
        entityType: 'CERTIFICATE',
        entityId: cert.ID,
        title: cert.alias,
        subtitle: cert.subjectDN,
        detail: `Expire dans ${cert.daysUntilExpiry} j · ${cert.status}`,
        score,
      });
    }
  }

  const results = [...resultMap.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 25);

  return { results, total: results.length, query: rawQuery };
}

module.exports = { search };
