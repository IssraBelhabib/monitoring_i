const cds = require('@sap/cds');
const { SELECT, UPDATE, DELETE, INSERT } = cds.ql;

const MS_24H = 24 * 60 * 60 * 1000;

function _daysUntil(dateStr) {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const target = new Date(dateStr);
  target.setHours(0, 0, 0, 0);
  return Math.ceil((target - now) / MS_24H);
}

function _certStatus(days) {
  if (days < 0) return 'EXPIRED';
  if (days <= 14) return 'EXPIRING_SOON';
  return 'VALID';
}

async function _recalculateAggregates(db) {
  const now = new Date();
  const since24h = new Date(now.getTime() - MS_24H);

  const interfaces = await db.run(SELECT.from('monitoring.Interfaces'));
  const messages = await db.run(SELECT.from('monitoring.Messages'));
  const channels = await db.run(SELECT.from('monitoring.Channels'));
  const certificates = await db.run(SELECT.from('monitoring.Certificates'));

  for (const iface of interfaces) {
    const ifaceMessages = messages.filter(m => m.interface_ID === iface.ID);
    const recent = ifaceMessages.filter(m => m.startedAt && new Date(m.startedAt) >= since24h);
    const pool = recent.length ? recent : ifaceMessages;
    const count = pool.length;
    const errors = pool.filter(m => m.status === 'ERROR').length;
    const errorRate = count ? Math.round((errors / count) * 10000) / 100 : 0;
    const sorted = [...ifaceMessages].sort((a, b) => new Date(b.startedAt || 0) - new Date(a.startedAt || 0));
    const hasChannelError = channels
      .filter(c => c.interface_ID === iface.ID)
      .some(c => c.state === 'ERROR');

    let status = 'ACTIVE';
    if (hasChannelError || errorRate > 5) status = 'ERROR';
    else if (!count) status = 'INACTIVE';

    await db.run(
      UPDATE('monitoring.Interfaces').set({
        errorRate24h: errorRate,
        messageCount24h: count,
        lastMessageAt: sorted[0]?.startedAt || null,
        status,
        collectedAt: now.toISOString(),
      }).where({ ID: iface.ID })
    );
  }

  for (const cert of certificates) {
    const days = _daysUntil(cert.validTo);
    await db.run(
      UPDATE('monitoring.Certificates').set({
        daysUntilExpiry: days,
        status: _certStatus(days),
        collectedAt: now.toISOString(),
      }).where({ ID: cert.ID })
    );
  }

  const ts = now.toISOString();
  for (const ch of channels) {
    await db.run(UPDATE('monitoring.Channels').set({ collectedAt: ts }).where({ ID: ch.ID }));
  }
  for (const msg of messages) {
    await db.run(UPDATE('monitoring.Messages').set({ collectedAt: ts }).where({ ID: msg.ID }));
  }
}

async function _refreshDashboardMetrics(db) {
  await db.run(DELETE.from('monitoring.DashboardMetrics'));

  const interfaces = await db.run(SELECT.from('monitoring.Interfaces'));
  const messages = await db.run(SELECT.from('monitoring.Messages'));
  const now = new Date();

  for (const iface of interfaces) {
    const ifaceMessages = messages.filter(m => m.interface_ID === iface.ID);
    const errors = ifaceMessages.filter(m => m.status === 'ERROR').length;
    const durations = ifaceMessages.filter(m => m.durationMs).map(m => m.durationMs);
    const avgLatency = durations.length
      ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
      : 0;
    const errorRate = iface.errorRate24h ?? 0;
    const volume = iface.messageCount24h ?? 0;

    await db.run(INSERT.into('monitoring.DashboardMetrics').entries([
      { ID: cds.utils.uuid(), metricType: 'ERROR_RATE', period: 'HOUR', timestamp: now.toISOString(), value: errorRate, count: errors, interface_ID: iface.ID },
      { ID: cds.utils.uuid(), metricType: 'VOLUME', period: 'HOUR', timestamp: now.toISOString(), value: volume, count: volume, interface_ID: iface.ID },
      { ID: cds.utils.uuid(), metricType: 'LATENCY', period: 'HOUR', timestamp: now.toISOString(), value: avgLatency, count: durations.length, interface_ID: iface.ID },
    ]));
  }
}

const localConnector = {
  async syncAll() {
    const db = await cds.connect.to('db');
    const { evaluateAll } = require('./notification-engine');
    const { createAutoIncidents } = require('./incident-engine');

    await _recalculateAggregates(db);
    await _refreshDashboardMetrics(db);

    const autoIncidents = await createAutoIncidents(db);
    const unreadNotifications = await evaluateAll(db);

    const counts = {};
    for (const [key, entity] of [
      ['interfaces', 'monitoring.Interfaces'],
      ['channels', 'monitoring.Channels'],
      ['messages', 'monitoring.Messages'],
      ['certificates', 'monitoring.Certificates'],
    ]) {
      counts[key] = (await db.run(SELECT.from(entity))).length;
    }

    return {
      ...counts,
      unreadNotifications,
      autoIncidentsCreated: autoIncidents.created,
      autoIncidentsMessages: autoIncidents.fromMessages,
      autoIncidentsChannels: autoIncidents.fromChannels,
      autoIncidentsCertificates: autoIncidents.fromCertificates,
      mode: 'local'
    };
  },
};

const sapConnector = {
  async syncAll() {
    throw new Error(
      'Connecteur SAP non configuré. ' +
      'Implémenter srv/lib/sap/po-client.js puis définir PO_CONNECTOR_MODE=sap'
    );
  },
};

const MODE = process.env.PO_CONNECTOR_MODE || 'local';
module.exports = MODE === 'sap' ? sapConnector : localConnector;
