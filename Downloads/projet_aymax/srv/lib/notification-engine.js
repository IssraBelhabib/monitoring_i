const cds = require('@sap/cds');
const { SELECT, INSERT } = cds.ql;

const MS_24H = 24 * 60 * 60 * 1000;

async function _exists(db, entity, where) {
  const rows = await db.run(SELECT.from(entity).where(where).limit(1));
  return rows.length > 0;
}

async function _notify(db, { rule, title, body, severity, links = {} }) {
  const where = {
    title,
    read: false,
    ...(links.interface_ID && { interface_ID: links.interface_ID }),
    ...(links.channel_ID && { channel_ID: links.channel_ID }),
    ...(links.certificate_ID && { certificate_ID: links.certificate_ID }),
    ...(links.message_ID && { message_ID: links.message_ID }),
  };

  if (await _exists(db, 'monitoring.Notifications', where)) return;

  await db.run(INSERT.into('monitoring.Notifications').entries({
    ID: cds.utils.uuid(),
    title,
    body,
    severity,
    read: false,
    rule_ID: rule.ID,
    ...links,
  }));
}

async function _evaluateInterfaceRules(db, rule) {
  const interfaces = await db.run(SELECT.from('monitoring.Interfaces'));
  for (const iface of interfaces) {
    if (iface.errorRate24h > 5) {
      await _notify(db, {
        rule,
        title: `Taux d'erreur élevé — ${iface.name}`,
        body: `L'interface "${iface.name}" affiche un taux d'erreur de ${iface.errorRate24h}% sur 24h (seuil : 5%).`,
        severity: iface.errorRate24h > 10 ? 'CRITICAL' : 'HIGH',
        links: { interface_ID: iface.ID },
      });
    }
  }
}

async function _evaluateChannelRules(db, rule) {
  const channels = await db.run(
    SELECT.from('monitoring.Channels').where({ state: 'ERROR' })
  );
  for (const ch of channels) {
    await _notify(db, {
      rule,
      title: `Canal en erreur — ${ch.channelId}`,
      body: ch.lastError || `Le canal ${ch.channelId} (${ch.adapterType}) est en état ERROR.`,
      severity: 'HIGH',
      links: { channel_ID: ch.ID, interface_ID: ch.interface_ID },
    });
  }
}

async function _evaluateCertificateRules(db, rule) {
  const certificates = await db.run(SELECT.from('monitoring.Certificates'));
  for (const cert of certificates) {
    if (cert.daysUntilExpiry <= 14) {
      const severity = cert.daysUntilExpiry < 0 ? 'CRITICAL'
        : cert.daysUntilExpiry <= 7 ? 'HIGH' : 'MEDIUM';
      await _notify(db, {
        rule,
        title: `Certificat ${cert.daysUntilExpiry < 0 ? 'expiré' : 'expirant'} — ${cert.alias}`,
        body: cert.daysUntilExpiry < 0
          ? `Le certificat "${cert.alias}" a expiré le ${cert.validTo}.`
          : `Le certificat "${cert.alias}" expire dans ${cert.daysUntilExpiry} jour(s) (${cert.validTo}).`,
        severity,
        links: { certificate_ID: cert.ID },
      });
    }
  }
}

async function _evaluateMessageRules(db, rule) {
  const since = new Date(Date.now() - MS_24H).toISOString();
  const messages = await db.run(
    SELECT.from('monitoring.Messages').where({ status: 'ERROR' })
  );
  const recent = messages.filter(m => m.startedAt && m.startedAt >= since);
  for (const msg of recent) {
    await _notify(db, {
      rule,
      title: `Message en erreur — ${msg.messageId}`,
      body: msg.errorText || `Le message ${msg.messageId} est en erreur.`,
      severity: 'HIGH',
      links: { message_ID: msg.ID, interface_ID: msg.interface_ID },
    });
  }
}

const EVALUATORS = {
  INTERFACE: _evaluateInterfaceRules,
  CHANNEL: _evaluateChannelRules,
  CERTIFICATE: _evaluateCertificateRules,
  MESSAGE: _evaluateMessageRules,
};

async function evaluateAll(db) {
  const rules = await db.run(
    SELECT.from('monitoring.NotificationRules').where({ active: true })
  );

  for (const rule of rules) {
    const evaluate = EVALUATORS[rule.entityType];
    if (evaluate) await evaluate(db, rule);
  }

  return (await db.run(
    SELECT.from('monitoring.Notifications').where({ read: false })
  )).length;
}

module.exports = { evaluateAll };
