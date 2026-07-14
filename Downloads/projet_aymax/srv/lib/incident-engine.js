'use strict';

const cds = require('@sap/cds');
const { SELECT, INSERT } = cds.ql;

const OPEN_STATUSES = ['OPEN', 'IN_PROGRESS'];
const CERT_AUTO_THRESHOLD_DAYS = 7;

async function _hasOpenIncident(db, where) {
  const rows = await db.run(SELECT.from('monitoring.Incidents').where(where));
  return rows.some(r => OPEN_STATUSES.includes(r.status));
}

async function _createIncident(db, entry) {
  const id = cds.utils.uuid();
  await db.run(INSERT.into('monitoring.Incidents').entries({
    ID: id,
    title: entry.title,
    description: entry.description || '',
    severity: entry.severity || 'MEDIUM',
    status: 'OPEN',
    source: 'AUTO',
    createdAt: new Date().toISOString(),
    createdBy: 'SYSTEM',
    message_ID: entry.message_ID || null,
    interface_ID: entry.interface_ID || null,
    channel_ID: entry.channel_ID || null,
    certificate_ID: entry.certificate_ID || null
  }));

  try {
    const { logAutoCreate } = require('./incident-workflow');
    await logAutoCreate(db, id, entry.title);
  } catch (e) {
    // table absente pendant migration : non bloquant
  }
  return id;
}

/**
 * Messages ERROR → incident AUTO, 1 par message (dédup OPEN/IN_PROGRESS).
 */
async function _fromErrorMessages(db) {
  let created = 0;
  const messages = await db.run(
    SELECT.from('monitoring.Messages').where({ status: 'ERROR' })
  );

  for (const msg of messages) {
    if (await _hasOpenIncident(db, { message_ID: msg.ID })) continue;

    await _createIncident(db, {
      title: `Message en erreur — ${msg.messageId}`,
      description: msg.errorText
        || `Le message ${msg.messageId} est en statut ERROR (${msg.errorCategory || 'sans catégorie'}).`,
      severity: 'HIGH',
      message_ID: msg.ID,
      interface_ID: msg.interface_ID,
      channel_ID: msg.senderChannel_ID || msg.receiverChannel_ID
    });
    created += 1;
  }
  return created;
}

/**
 * Canaux ERROR → incident AUTO si aucun incident ouvert déjà lié au canal.
 */
async function _fromErrorChannels(db) {
  let created = 0;
  const channels = await db.run(
    SELECT.from('monitoring.Channels').where({ state: 'ERROR' })
  );

  for (const ch of channels) {
    if (await _hasOpenIncident(db, { channel_ID: ch.ID })) continue;

    await _createIncident(db, {
      title: `Canal en erreur — ${ch.channelId}`,
      description: ch.lastError
        || `Le canal ${ch.channelId} (${ch.adapterType}/${ch.direction}) est en état ERROR.`,
      severity: 'HIGH',
      channel_ID: ch.ID,
      interface_ID: ch.interface_ID
    });
    created += 1;
  }
  return created;
}

/**
 * Certificats expirés ou ≤ 7 jours → incident AUTO.
 */
async function _fromAtRiskCertificates(db) {
  let created = 0;
  const certificates = await db.run(SELECT.from('monitoring.Certificates'));

  for (const cert of certificates) {
    const days = cert.daysUntilExpiry;
    if (days == null || days > CERT_AUTO_THRESHOLD_DAYS) continue;
    if (await _hasOpenIncident(db, { certificate_ID: cert.ID })) continue;

    const expired = days < 0;
    await _createIncident(db, {
      title: expired
        ? `Certificat expiré — ${cert.alias}`
        : `Certificat expire dans ${days} jour(s) — ${cert.alias}`,
      description: expired
        ? `Le certificat "${cert.alias}" a expiré le ${cert.validTo} (keystore ${cert.keystoreView || '—'}).`
        : `Le certificat "${cert.alias}" expire le ${cert.validTo} (J-${days}). Renouveler avant coupure du canal SSL.`,
      severity: expired || days <= 3 ? 'CRITICAL' : days <= 7 ? 'HIGH' : 'MEDIUM',
      certificate_ID: cert.ID,
      channel_ID: cert.channel_ID
    });
    created += 1;
  }
  return created;
}

/**
 * Évalue les sources d'incidents auto après agrégats / avant ou après notifications.
 * @returns {{ created: number, fromMessages: number, fromChannels: number, fromCertificates: number }}
 */
async function createAutoIncidents(db) {
  const fromMessages = await _fromErrorMessages(db);
  const fromChannels = await _fromErrorChannels(db);
  const fromCertificates = await _fromAtRiskCertificates(db);

  return {
    created: fromMessages + fromChannels + fromCertificates,
    fromMessages,
    fromChannels,
    fromCertificates
  };
}

module.exports = {
  createAutoIncidents,
  CERT_AUTO_THRESHOLD_DAYS
};
