'use strict';

const cds = require('@sap/cds');
const { SELECT, UPDATE, INSERT } = cds.ql;

function currentUser(req) {
  const fromEnv = process.env.MONITORING_USER;
  if (fromEnv) return fromEnv;
  const fromReq = req?.user?.id;
  if (fromReq && fromReq !== 'anonymous' && fromReq !== 'unknown') return fromReq;
  return 'EXPLOITANT';
}

async function _getIncident(db, id) {
  const rows = await db.run(SELECT.from('monitoring.Incidents').where({ ID: id }));
  if (!rows.length) {
    const err = new Error(`Incident ${id} introuvable`);
    err.code = 404;
    throw err;
  }
  return rows[0];
}

async function _addActivity(db, incidentId, { activityType, text, author }) {
  const id = cds.utils.uuid();
  await db.run(INSERT.into('monitoring.IncidentActivities').entries({
    ID: id,
    activityType: activityType || 'COMMENT',
    text: text || '',
    author: author || 'SYSTEM',
    createdAt: new Date().toISOString(),
    incident_ID: incidentId
  }));
  return id;
}

async function takeOwnership(incidentId, assignee, req) {
  const db = await cds.connect.to('db');
  const incident = await _getIncident(db, incidentId);
  const user = assignee || currentUser(req);

  if (incident.status === 'RESOLVED' || incident.status === 'CLOSED') {
    const err = new Error('Impossible de prendre en charge un incident résolu — rouvrez-le d\'abord');
    err.code = 400;
    throw err;
  }

  await db.run(
    UPDATE('monitoring.Incidents').set({
      assignedTo: user,
      assignedAt: new Date().toISOString(),
      status: 'IN_PROGRESS'
    }).where({ ID: incidentId })
  );

  await _addActivity(db, incidentId, {
    activityType: 'TAKE_OWNERSHIP',
    text: `Prise en charge par ${user}`,
    author: user
  });

  return { incidentId, assignedTo: user, status: 'IN_PROGRESS' };
}

async function addComment(incidentId, text, req) {
  const db = await cds.connect.to('db');
  await _getIncident(db, incidentId);
  const user = currentUser(req);
  const trimmed = (text || '').trim();
  if (!trimmed) {
    const err = new Error('Le commentaire ne peut pas être vide');
    err.code = 400;
    throw err;
  }

  const activityId = await _addActivity(db, incidentId, {
    activityType: 'COMMENT',
    text: trimmed,
    author: user
  });

  return { activityId, incidentId, author: user };
}

async function resolveIncident(incidentId, comment, req) {
  const db = await cds.connect.to('db');
  const incident = await _getIncident(db, incidentId);
  const user = currentUser(req);

  if (incident.status === 'RESOLVED' || incident.status === 'CLOSED') {
    const err = new Error('Incident déjà résolu');
    err.code = 400;
    throw err;
  }

  const now = new Date().toISOString();
  const patch = {
    status: 'RESOLVED',
    resolvedAt: now
  };
  if (!incident.assignedTo) {
    patch.assignedTo = user;
    patch.assignedAt = now;
  }

  await db.run(UPDATE('monitoring.Incidents').set(patch).where({ ID: incidentId }));

  const note = (comment || '').trim()
    || `Incident résolu par ${user}`;
  await _addActivity(db, incidentId, {
    activityType: 'RESOLVE',
    text: note,
    author: user
  });

  return { incidentId, status: 'RESOLVED', resolvedAt: now };
}

async function reopenIncident(incidentId, comment, req) {
  const db = await cds.connect.to('db');
  const incident = await _getIncident(db, incidentId);
  const user = currentUser(req);

  if (incident.status !== 'RESOLVED' && incident.status !== 'CLOSED') {
    const err = new Error('Seuls les incidents résolus ou fermés peuvent être rouverts');
    err.code = 400;
    throw err;
  }

  await db.run(
    UPDATE('monitoring.Incidents').set({
      status: 'IN_PROGRESS',
      resolvedAt: null
    }).where({ ID: incidentId })
  );

  await _addActivity(db, incidentId, {
    activityType: 'REOPEN',
    text: (comment || '').trim() || `Incident rouvert par ${user}`,
    author: user
  });

  return { incidentId, status: 'IN_PROGRESS' };
}

/** Activité CREATE lors de la création d'un incident AUTO (optionnel). */
async function logAutoCreate(db, incidentId, text) {
  await _addActivity(db, incidentId, {
    activityType: 'CREATE',
    text: text || 'Incident créé automatiquement',
    author: 'SYSTEM'
  });
}

module.exports = {
  takeOwnership,
  addComment,
  resolveIncident,
  reopenIncident,
  logAutoCreate,
  currentUser
};
