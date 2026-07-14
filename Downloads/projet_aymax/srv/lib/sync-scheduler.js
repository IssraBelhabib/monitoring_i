'use strict';

const cds = require('@sap/cds');
const { SELECT, UPDATE, INSERT } = cds.ql;

const STATUS_ID = 'MAIN';
const DEFAULT_INTERVAL_SEC = Number(process.env.SYNC_POLL_INTERVAL_SEC || 120);

let _syncing = false;
let _pollTimer = null;

async function _ensureStatusRow(db) {
  const rows = await db.run(SELECT.from('monitoring.SyncStatus').where({ ID: STATUS_ID }));
  if (rows.length) return rows[0];

  const entry = {
    ID: STATUS_ID,
    lastSyncAt: null,
    mode: process.env.PO_CONNECTOR_MODE || 'local',
    lastAutoIncidents: 0,
    lastUnreadNotifications: 0,
    lastError: null,
    autoPollEnabled: true,
    autoPollIntervalSec: DEFAULT_INTERVAL_SEC
  };
  await db.run(INSERT.into('monitoring.SyncStatus').entries(entry));
  return entry;
}

async function saveSyncSuccess(result) {
  try {
    const db = await cds.connect.to('db');
    await _ensureStatusRow(db);
    const now = new Date().toISOString();

    await db.run(
      UPDATE('monitoring.SyncStatus').set({
        lastSyncAt: now,
        mode: result.mode || process.env.PO_CONNECTOR_MODE || 'local',
        lastAutoIncidents: result.autoIncidentsCreated || 0,
        lastUnreadNotifications: result.unreadNotifications || 0,
        lastError: null,
        autoPollIntervalSec: DEFAULT_INTERVAL_SEC
      }).where({ ID: STATUS_ID })
    );

    return { ...result, syncedAt: now, skipped: false };
  } catch (err) {
    console.warn('[sync] impossible de persister SyncStatus:', err.message);
    return { ...result, syncedAt: new Date().toISOString(), skipped: false };
  }
}

async function saveSyncError(errorMessage) {
  try {
    const db = await cds.connect.to('db');
    await _ensureStatusRow(db);
    await db.run(
      UPDATE('monitoring.SyncStatus').set({
        lastError: errorMessage,
        mode: process.env.PO_CONNECTOR_MODE || 'local',
        autoPollIntervalSec: DEFAULT_INTERVAL_SEC
      }).where({ ID: STATUS_ID })
    );
  } catch (err) {
    console.warn('[sync] impossible de persister erreur SyncStatus:', err.message);
  }
}

async function getSyncStatus() {
  try {
    const db = await cds.connect.to('db');
    const row = await _ensureStatusRow(db);
    const envPoll = process.env.SYNC_AUTO_POLL;
    const autoPollEnabled = envPoll == null
      ? row.autoPollEnabled !== false
      : envPoll !== 'false' && envPoll !== '0';

    return {
      lastSyncAt: row.lastSyncAt || null,
      mode: row.mode || process.env.PO_CONNECTOR_MODE || 'local',
      lastAutoIncidents: row.lastAutoIncidents || 0,
      lastUnreadNotifications: row.lastUnreadNotifications || 0,
      lastError: row.lastError || null,
      autoPollEnabled,
      autoPollIntervalSec: Number(row.autoPollIntervalSec || DEFAULT_INTERVAL_SEC),
      syncing: _syncing
    };
  } catch (err) {
    console.warn('[sync] getSyncStatus fallback:', err.message);
    return {
      lastSyncAt: null,
      mode: process.env.PO_CONNECTOR_MODE || 'local',
      lastAutoIncidents: 0,
      lastUnreadNotifications: 0,
      lastError: err.message,
      autoPollEnabled: process.env.SYNC_AUTO_POLL !== 'false',
      autoPollIntervalSec: DEFAULT_INTERVAL_SEC,
      syncing: _syncing
    };
  }
}

/**
 * Synchro avec verrou anti-chevauchement (manuel + polling).
 */
async function runSync(opts = {}) {
  if (_syncing) {
    const status = await getSyncStatus();
    return {
      skipped: true,
      interfaces: 0,
      channels: 0,
      messages: 0,
      certificates: 0,
      unreadNotifications: status.lastUnreadNotifications || 0,
      autoIncidentsCreated: 0,
      autoIncidentsMessages: 0,
      autoIncidentsChannels: 0,
      autoIncidentsCertificates: 0,
      mode: status.mode,
      syncedAt: status.lastSyncAt
    };
  }

  _syncing = true;
  try {
    const poConnector = require('./po-connector');
    const result = await poConnector.syncAll();
    const saved = await saveSyncSuccess(result);
    if (!opts.silent) {
      console.log(
        `[sync] OK mode=${saved.mode} incidents=${saved.autoIncidentsCreated || 0} notifs=${saved.unreadNotifications || 0}`
      );
    }
    return saved;
  } catch (err) {
    console.error('[sync] ERREUR:', err.message);
    await saveSyncError(err.message);
    throw err;
  } finally {
    _syncing = false;
  }
}

function startAutoPoll() {
  if (_pollTimer) return;

  const enabled = process.env.SYNC_AUTO_POLL;
  if (enabled === 'false' || enabled === '0') {
    console.log('[sync] polling automatique désactivé (SYNC_AUTO_POLL=false)');
    return;
  }

  const intervalSec = Math.max(30, DEFAULT_INTERVAL_SEC);
  console.log(`[sync] polling automatique toutes les ${intervalSec}s`);

  setTimeout(() => {
    runSync({ silent: true }).catch(() => {});
  }, 5000);

  _pollTimer = setInterval(() => {
    runSync({ silent: true }).catch(() => {});
  }, intervalSec * 1000);
}

function stopAutoPoll() {
  if (_pollTimer) {
    clearInterval(_pollTimer);
    _pollTimer = null;
  }
}

module.exports = {
  runSync,
  getSyncStatus,
  startAutoPoll,
  stopAutoPoll,
  STATUS_ID
};
