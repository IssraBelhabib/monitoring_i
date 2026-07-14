const cds = require('@sap/cds');
const { SELECT, UPDATE } = cds.ql;
const aiAssistant = require('./lib/ai-assistant');
const searchEngine = require('./lib/search-engine');
const dashboardStats = require('./lib/dashboard-stats');
const syncScheduler = require('./lib/sync-scheduler');
const incidentWorkflow = require('./lib/incident-workflow');

function _handleWorkflowError(req, err) {
  if (err.code === 404) return req.reject(404, err.message);
  if (err.code === 400) return req.reject(400, err.message);
  throw err;
}

module.exports = cds.service.impl(async function () {

  this.on('syncFromPO', async () => syncScheduler.runSync({ silent: false }));

  this.on('getSyncStatus', async () => syncScheduler.getSyncStatus());

  this.on('markAllNotificationsRead', async () => {
    const db = await cds.connect.to('db');
    const unread = await db.run(
      SELECT.from('monitoring.Notifications').where({ read: false })
    );
    for (const n of unread) {
      await db.run(
        UPDATE('monitoring.Notifications').set({ read: true }).where({ ID: n.ID })
      );
    }
    return { updated: unread.length };
  });

  this.on('search', async (req) => searchEngine.search(req.data.query));

  this.on('getDashboardStats', async () => dashboardStats.getDashboardStats());

  this.before('CREATE', 'Incidents', (req) => {
    req.data.source = req.data.source || 'MANUAL';
    req.data.status = req.data.status || 'OPEN';
    req.data.createdBy = req.data.createdBy || 'EXPLOITANT';
    if (!req.data.severity) req.data.severity = 'MEDIUM';
  });

  this.after('CREATE', 'Incidents', async (data) => {
    if (!data?.ID) return;
    try {
      const db = await cds.connect.to('db');
      await incidentWorkflow.logAutoCreate(
        db,
        data.ID,
        `Incident créé (${data.source || 'MANUAL'}) — ${data.title || ''}`
      );
    } catch (e) {
      console.warn('log CREATE activity:', e.message);
    }
  });

  this.on('takeOwnership', async (req) => {
    try {
      return await incidentWorkflow.takeOwnership(
        req.data.incidentId,
        req.data.assignee,
        req
      );
    } catch (err) {
      return _handleWorkflowError(req, err);
    }
  });

  this.on('addIncidentComment', async (req) => {
    try {
      return await incidentWorkflow.addComment(req.data.incidentId, req.data.text, req);
    } catch (err) {
      return _handleWorkflowError(req, err);
    }
  });

  this.on('resolveIncident', async (req) => {
    try {
      return await incidentWorkflow.resolveIncident(req.data.incidentId, req.data.comment, req);
    } catch (err) {
      return _handleWorkflowError(req, err);
    }
  });

  this.on('reopenIncident', async (req) => {
    try {
      return await incidentWorkflow.reopenIncident(req.data.incidentId, req.data.comment, req);
    } catch (err) {
      return _handleWorkflowError(req, err);
    }
  });

  this.on('suggestSolution', async (req) => {
    try {
      return await aiAssistant.suggestForMessage(req.data.messageId);
    } catch (err) {
      return _handleWorkflowError(req, err);
    }
  });

  this.on('suggestSolutionForIncident', async (req) => {
    try {
      return await aiAssistant.suggestForIncident(req.data.incidentId);
    } catch (err) {
      return _handleWorkflowError(req, err);
    }
  });

});

cds.on('served', () => {
  syncScheduler.startAutoPoll();
});
