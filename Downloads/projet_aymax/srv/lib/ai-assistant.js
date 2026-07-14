/**
 * Assistant IA — analyse d'erreurs PO (sans doublons, contexte enrichi)
 */

const cds = require('@sap/cds');
const { SELECT, INSERT } = cds.ql;

const MOCK_KNOWLEDGE = [
  {
    match: /timeout|timed out|read timed out/i,
    solution: 'Augmenter le timeout HTTP du canal REST (paramètre http.timeout) de 30s à 120s. Vérifier la disponibilité de l\'endpoint distant et les règles firewall/proxy.',
    confidence: 0.87,
    priority: 10,
  },
  {
    match: /certificate|ssl|tls|keystore/i,
    solution: 'Vérifier la validité du certificat dans le Keystore PO (Transaction NetWeaver). Renouveler le certificat expiré et redémarrer le canal concerné.',
    confidence: 0.92,
    priority: 9,
  },
  {
    match: /mapping|transformation|xslt/i,
    solution: 'Ouvrir le Message Monitor, consulter le payload source et valider le mapping dans l\'Integration Directory. Tester le mapping avec l\'outil de simulation PO.',
    confidence: 0.78,
    priority: 8,
  },
  {
    match: /connection refused|unreachable|connection failed/i,
    solution: 'Vérifier que le serveur cible est joignable (ping, telnet sur le port). Contrôler la configuration du canal (host, port, credentials) dans l\'Integration Directory.',
    confidence: 0.85,
    priority: 9,
  },
  {
    match: /http connection failed/i,
    solution: 'Contrôler l\'état du canal HTTP/REST, les credentials et le timeout. Tester l\'URL cible hors PO (Postman/curl) puis relancer le canal après correction.',
    confidence: 0.84,
    priority: 11,
  },
];

function buildSignature(message) {
  const category = message.errorCategory || 'UNKNOWN';
  const text = (message.errorText || '').slice(0, 120);
  return `${category}:${text}`;
}

function normalizeSolution(text) {
  return (text || '')
    .replace(/^\[Cas similaire résolu\]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function toResponse(suggestion, incident, similarFound, cached = false) {
  return {
    suggestionId: suggestion.ID,
    incidentId: incident.ID,
    suggestedSolution: suggestion.suggestedSolution,
    confidence: suggestion.confidence,
    model: suggestion.model,
    similarFound: !!similarFound,
    errorSignature: suggestion.errorSignature,
    cached,
  };
}

async function loadMessageContext(db, message) {
  const [logs, senderChannel, receiverChannel] = await Promise.all([
    db.run(
      SELECT.from('monitoring.MessageLogs')
        .where({ message_ID: message.ID })
        .orderBy('sequence')
        .limit(8)
    ),
    message.senderChannel_ID
      ? db.run(SELECT.one.from('monitoring.Channels').where({ ID: message.senderChannel_ID }))
      : null,
    message.receiverChannel_ID
      ? db.run(SELECT.one.from('monitoring.Channels').where({ ID: message.receiverChannel_ID }))
      : null,
  ]);

  return { logs: logs || [], senderChannel, receiverChannel };
}

async function findSimilarResolved(db, signature, errorText) {
  const resolved = await db.run(
    SELECT.from('monitoring.Incidents').where({ status: 'RESOLVED' }).limit(20)
  );

  for (const inc of resolved) {
    const suggestions = await db.run(
      SELECT.from('monitoring.AISuggestions').where({ incident_ID: inc.ID }).limit(1)
    );
    if (suggestions.length && suggestions[0].errorSignature === signature) {
      return { incident: inc, suggestion: suggestions[0] };
    }
  }

  const keywords = (errorText || '').toLowerCase();
  for (const entry of MOCK_KNOWLEDGE) {
    if (entry.match.test(keywords)) {
      const past = resolved.find(i => i.description && entry.match.test(i.description));
      if (past) return { incident: past, suggestion: null };
    }
  }

  return null;
}

function pickBestKnowledge(haystack) {
  const matches = MOCK_KNOWLEDGE
    .filter(entry => entry.match.test(haystack))
    .sort((a, b) => (b.priority || 0) - (a.priority || 0));
  return matches[0] || null;
}

function buildContextHint(context) {
  const parts = [];
  if (context.senderChannel) {
    parts.push(`Canal sender ${context.senderChannel.channelId} (${context.senderChannel.adapterType}, état ${context.senderChannel.state})`);
  }
  if (context.receiverChannel) {
    parts.push(`Canal receiver ${context.receiverChannel.channelId} (${context.receiverChannel.adapterType})`);
  }
  const errorLogs = (context.logs || []).filter(l => l.logLevel === 'ERROR').slice(0, 2);
  if (errorLogs.length) {
    parts.push(`Logs : ${errorLogs.map(l => l.text).join(' | ')}`);
  }
  return parts.join('. ');
}

function mockSuggest(message, similar, context) {
  if (similar?.suggestion) {
    const base = similar.suggestion.suggestedSolution.replace(/^\[Cas similaire résolu\]\s*/i, '');
    return {
      solution: `[Cas similaire résolu] ${base}`,
      confidence: Math.min(0.95, (similar.suggestion.confidence || 0.8) + 0.05),
    };
  }

  const haystack = `${message.errorCategory} ${message.errorText} ${buildContextHint(context)}`;
  const entry = pickBestKnowledge(haystack);
  if (entry) {
    let solution = entry.solution;
    const hint = buildContextHint(context);
    if (hint) solution += ` Contexte PO : ${hint}.`;
    return { solution, confidence: entry.confidence };
  }

  const hint = buildContextHint(context);
  return {
    solution: `Analyser le message ${message.messageId} dans le Message Monitor PO. `
      + `Vérifier les canaux ${message.senderComponent} → ${message.receiverComponent} et la configuration Integration Directory. `
      + `Erreur : ${message.errorText || 'non spécifiée'}.`
      + (hint ? ` ${hint}` : ''),
    confidence: 0.55,
  };
}

function buildPrompt(message, similar, context) {
  let prompt = `Tu es un expert SAP PO 7.5. Un message d'intégration est en erreur.

Message ID: ${message.messageId}
Expéditeur: ${message.senderComponent} → Destinataire: ${message.receiverComponent}
Catégorie: ${message.errorCategory || 'N/A'}
Erreur: ${message.errorText || 'N/A'}
${buildContextHint(context)}
`;

  if (similar?.suggestion) {
    prompt += `\nCas similaire résolu :\n${similar.suggestion.suggestedSolution}\n`;
  }

  prompt += '\nPropose UNE solution concrète (3-5 phrases), sans répéter des étapes identiques.';
  return prompt;
}

async function callAnthropic(message, similar, context) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY non configurée');

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-20250514',
      max_tokens: 1024,
      messages: [{ role: 'user', content: buildPrompt(message, similar, context) }],
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Anthropic API ${response.status}: ${err}`);
  }

  const data = await response.json();
  return { solution: data.content?.[0]?.text || 'Aucune réponse du modèle.', confidence: 0.9 };
}

async function ensureIncident(db, message) {
  let incident = await db.run(
    SELECT.one.from('monitoring.Incidents').where({ message_ID: message.ID })
  );

  if (incident) return incident;

  incident = {
    ID: cds.utils.uuid(),
    title: `Erreur message ${message.messageId}`,
    description: message.errorText || `Message en erreur — ${message.messageId}`,
    severity: 'HIGH',
    status: 'OPEN',
    source: 'AUTO',
    createdBy: 'SYSTEM',
    message_ID: message.ID,
    interface_ID: message.interface_ID || null,
    channel_ID: message.senderChannel_ID || null,
  };

  await db.run(INSERT.into('monitoring.Incidents').entries(incident));
  return incident;
}

async function findExistingSuggestion(db, incidentId, signature) {
  const suggestions = await db.run(
    SELECT.from('monitoring.AISuggestions')
      .where({ incident_ID: incidentId })
      .orderBy('createdAt desc')
  );

  const exact = suggestions.find(s => s.errorSignature === signature);
  if (exact) return exact;

  if (!suggestions.length) return null;

  const latest = suggestions[0];
  const recentMs = Date.now() - new Date(latest.createdAt || 0).getTime();
  if (recentMs < 3600000) return latest;

  return null;
}

async function suggestForMessage(messageId) {
  const db = await cds.connect.to('db');

  const message = await db.run(
    SELECT.one.from('monitoring.Messages').where({ ID: messageId })
  );
  if (!message) {
    const err = new Error(`Message ${messageId} introuvable`);
    err.code = 404;
    throw err;
  }
  if (message.status !== 'ERROR') {
    const err = new Error('Suggestion IA disponible uniquement pour les messages en erreur');
    err.code = 400;
    throw err;
  }

  const signature = buildSignature(message);
  const incident = await ensureIncident(db, message);

  const existing = await findExistingSuggestion(db, incident.ID, signature);
  if (existing) {
    const similar = existing.similarIncident_ID
      ? { incident: { ID: existing.similarIncident_ID } }
      : null;
    return toResponse(existing, incident, similar, true);
  }

  const [similar, context] = await Promise.all([
    findSimilarResolved(db, signature, message.errorText),
    loadMessageContext(db, message),
  ]);

  const provider = process.env.AI_PROVIDER || 'mock';
  let result;
  let model;

  if (provider === 'anthropic') {
    result = await callAnthropic(message, similar, context);
    model = process.env.ANTHROPIC_MODEL || 'claude-sonnet';
  } else {
    result = mockSuggest(message, similar, context);
    model = 'mock-local';
  }

  const normalizedNew = normalizeSolution(result.solution);
  const duplicate = (await db.run(
    SELECT.from('monitoring.AISuggestions').where({ incident_ID: incident.ID })
  )).find(s => normalizeSolution(s.suggestedSolution) === normalizedNew);

  if (duplicate) {
    return toResponse(duplicate, incident, similar, true);
  }

  const suggestion = {
    ID: cds.utils.uuid(),
    errorSignature: signature,
    suggestedSolution: result.solution,
    confidence: result.confidence,
    model,
    acceptedByUser: false,
    incident_ID: incident.ID,
    similarIncident_ID: similar?.incident?.ID || null,
  };

  await db.run(INSERT.into('monitoring.AISuggestions').entries(suggestion));
  return toResponse(suggestion, incident, similar, false);
}

function buildIncidentSignature(incident, extra = '') {
  const base = `${incident.title}:${(incident.description || '').slice(0, 120)}`;
  return extra ? `${extra}:${base}` : base;
}

function mockSuggestCertificate(cert, incident, channel) {
  const days = cert.daysUntilExpiry;
  let solution;
  let confidence = 0.9;

  if (cert.status === 'EXPIRED') {
    solution = `Certificat ${cert.alias} expiré. Renouveler immédiatement dans le Keystore PO (vue ${cert.keystoreView || 'TenantSSL'}), `
      + `mettre à jour le binding SSL du canal concerné et redémarrer le canal. Vérifier que les partenaires ont le nouveau certificat.`;
    confidence = 0.95;
  } else if (cert.status === 'EXPIRING_SOON') {
    solution = `Le certificat ${cert.alias} expire dans ${days} jours (${cert.validTo}). `
      + `Planifier le renouvellement : générer une CSR, obtenir le certificat signé, l'importer dans le Keystore PO (vue ${cert.keystoreView || 'TenantSSL'}), `
      + `puis mettre à jour le canal SSL${channel ? ` ${channel.channelId}` : ''} et redémarrer avant la date d'expiration.`;
    confidence = 0.92;
  } else {
    solution = `Vérifier le certificat ${cert.alias} dans le Keystore PO. S'assurer que la chaîne de certification est complète et que le canal utilise le bon alias.`;
    confidence = 0.75;
  }

  if (incident.description) {
    solution += ` Contexte : ${incident.description.slice(0, 150)}.`;
  }

  return { solution, confidence };
}

function mockSuggestChannel(channel, incident) {
  const haystack = `${incident.description} ${channel.lastError || ''}`;
  const entry = pickBestKnowledge(haystack);
  if (entry) {
    return {
      solution: `${entry.solution} Canal concerné : ${channel.channelId} (${channel.adapterType}, état ${channel.state}).`,
      confidence: entry.confidence,
    };
  }
  return {
    solution: `Analyser le canal ${channel.channelId} (${channel.adapterType}) dans l'Integration Directory. `
      + `État actuel : ${channel.state}. ${channel.lastError ? `Dernière erreur : ${channel.lastError}.` : ''} `
      + `Redémarrer le canal après vérification de la configuration.`,
    confidence: 0.65,
  };
}

function mockSuggestGeneric(incident) {
  const haystack = `${incident.title} ${incident.description}`;
  const entry = pickBestKnowledge(haystack);
  if (entry) {
    return { solution: entry.solution, confidence: entry.confidence };
  }
  return {
    solution: `Analyser l'incident « ${incident.title} » : ${incident.description || 'pas de description'}. `
      + `Vérifier les objets liés dans l'Integration Directory et le Message Monitor PO.`,
    confidence: 0.55,
  };
}

async function persistSuggestion(db, incident, signature, result, model, similar) {
  const normalizedNew = normalizeSolution(result.solution);
  const duplicate = (await db.run(
    SELECT.from('monitoring.AISuggestions').where({ incident_ID: incident.ID })
  )).find(s => normalizeSolution(s.suggestedSolution) === normalizedNew);

  if (duplicate) {
    return toResponse(duplicate, incident, similar, true);
  }

  const suggestion = {
    ID: cds.utils.uuid(),
    errorSignature: signature,
    suggestedSolution: result.solution,
    confidence: result.confidence,
    model,
    acceptedByUser: false,
    incident_ID: incident.ID,
    similarIncident_ID: similar?.incident?.ID || null,
  };

  await db.run(INSERT.into('monitoring.AISuggestions').entries(suggestion));
  return toResponse(suggestion, incident, similar, false);
}

async function suggestForIncident(incidentId) {
  const db = await cds.connect.to('db');

  const incident = await db.run(
    SELECT.one.from('monitoring.Incidents').where({ ID: incidentId })
  );
  if (!incident) {
    const err = new Error(`Incident ${incidentId} introuvable`);
    err.code = 404;
    throw err;
  }

  if (incident.message_ID) {
    return suggestForMessage(incident.message_ID);
  }

  if (!['OPEN', 'IN_PROGRESS'].includes(incident.status)) {
    const err = new Error('Suggestion IA disponible uniquement pour les incidents ouverts');
    err.code = 400;
    throw err;
  }

  let signature;
  let result;
  let similar = null;
  const provider = process.env.AI_PROVIDER || 'mock';
  const model = provider === 'anthropic'
    ? (process.env.ANTHROPIC_MODEL || 'claude-sonnet')
    : 'mock-local';

  if (incident.certificate_ID) {
    const cert = await db.run(
      SELECT.one.from('monitoring.Certificates').where({ ID: incident.certificate_ID })
    );
    if (!cert) {
      const err = new Error('Certificat lié introuvable');
      err.code = 404;
      throw err;
    }
    const channel = cert.channel_ID
      ? await db.run(SELECT.one.from('monitoring.Channels').where({ ID: cert.channel_ID }))
      : null;

    signature = buildIncidentSignature(incident, `CERT:${cert.alias}:${cert.status}`);
    const existing = await findExistingSuggestion(db, incident.ID, signature);
    if (existing) {
      return toResponse(existing, incident, null, true);
    }

    similar = await findSimilarResolved(db, signature, incident.description);
    result = mockSuggestCertificate(cert, incident, channel);
  } else if (incident.channel_ID) {
    const channel = await db.run(
      SELECT.one.from('monitoring.Channels').where({ ID: incident.channel_ID })
    );
    signature = buildIncidentSignature(incident, `CH:${channel?.channelId || incident.channel_ID}`);
    const existing = await findExistingSuggestion(db, incident.ID, signature);
    if (existing) {
      return toResponse(existing, incident, null, true);
    }

    similar = await findSimilarResolved(db, signature, incident.description);
    result = channel ? mockSuggestChannel(channel, incident) : mockSuggestGeneric(incident);
  } else {
    signature = buildIncidentSignature(incident);
    const existing = await findExistingSuggestion(db, incident.ID, signature);
    if (existing) {
      return toResponse(existing, incident, null, true);
    }

    similar = await findSimilarResolved(db, signature, incident.description);
    result = mockSuggestGeneric(incident);
  }

  return persistSuggestion(db, incident, signature, result, model, similar);
}

module.exports = { suggestForMessage, suggestForIncident, buildSignature };
