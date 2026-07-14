/**
 * Statistiques agrégées pour le tableau de bord
 */

const cds = require('@sap/cds');
const { SELECT } = cds.ql;

const MS_24H = 24 * 60 * 60 * 1000;

function pct(count, total) {
  return total ? Math.round((count / total) * 10000) / 100 : 0;
}

async function getDashboardStats() {
  const db = await cds.connect.to('db');
  const since24h = new Date(Date.now() - MS_24H).toISOString();

  const [messages, channels, incidents, interfaces, metrics, certificates] = await Promise.all([
    db.run(SELECT.from('monitoring.Messages')),
    db.run(SELECT.from('monitoring.Channels')),
    db.run(SELECT.from('monitoring.Incidents')),
    db.run(SELECT.from('monitoring.Interfaces')),
    db.run(SELECT.from('monitoring.DashboardMetrics')),
    db.run(SELECT.from('monitoring.Certificates')),
  ]);

  const openIncidents = incidents.filter(i => ['OPEN', 'IN_PROGRESS'].includes(i.status));
  const recentMessages = messages.filter(m => m.startedAt && m.startedAt >= since24h);
  const pool = recentMessages.length ? recentMessages : messages;
  const totalMsg = pool.length;
  const successful = pool.filter(m => m.status === 'SUCCESSFUL').length;
  const errors = pool.filter(m => m.status === 'ERROR').length;

  const statusOrder = ['SUCCESSFUL', 'ERROR', 'SCHEDULED', 'PENDING', 'CANCELED'];
  const messagesByStatus = statusOrder
    .map(status => {
      const count = pool.filter(m => m.status === status).length;
      return { status, count, percent: pct(count, totalMsg) };
    })
    .filter(row => row.count > 0);

  const channelStates = ['STARTED', 'STOPPED', 'ERROR'];
  const totalCh = channels.length;
  const channelsByState = channelStates
    .map(state => {
      const count = channels.filter(c => c.state === state).length;
      return { state, count, percent: pct(count, totalCh) };
    })
    .filter(row => row.count > 0);

  const severities = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];
  const incidentsBySeverity = severities
    .map(severity => ({
      severity,
      count: openIncidents.filter(i => i.severity === severity).length,
    }))
    .filter(row => row.count > 0);

  const topErrorInterfaces = [...interfaces]
    .sort((a, b) => (b.errorRate24h || 0) - (a.errorRate24h || 0))
    .slice(0, 5)
    .map(i => ({
      interfaceId: i.ID,
      name: i.name,
      errorRate: i.errorRate24h || 0,
      volume: i.messageCount24h || 0,
    }));

  const metricTypes = ['ERROR_RATE', 'VOLUME', 'LATENCY'];
  const metricSummary = metricTypes.map(metricType => {
    const rows = metrics.filter(m => m.metricType === metricType);
    const values = rows.map(r => Number(r.value)).filter(v => !Number.isNaN(v));
    const avgValue = values.length
      ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100
      : 0;
    const maxValue = values.length ? Math.max(...values) : 0;
    return { metricType, avgValue, maxValue };
  });

  const durations = pool.filter(m => m.durationMs).map(m => m.durationMs);
  const avgLatencyMs = durations.length
    ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
    : 0;

  const certsValid = certificates.filter(c => c.status === 'VALID').length;
  const certsAtRisk = certificates.filter(c => ['EXPIRING_SOON', 'EXPIRED'].includes(c.status)).length;

  return {
    successRate: pct(successful, totalMsg),
    globalErrorRate: pct(errors, totalMsg),
    avgLatencyMs,
    totalMessages: messages.length,
    totalMessages24h: recentMessages.length || pool.length,
    activeChannels: channels.filter(c => c.state === 'STARTED').length,
    stoppedChannels: channels.filter(c => c.state === 'STOPPED').length,
    errorChannels: channels.filter(c => c.state === 'ERROR').length,
    openIncidents: openIncidents.length,
    certsValid,
    certsAtRisk,
    messagesByStatus,
    channelsByState,
    incidentsBySeverity,
    topErrorInterfaces,
    metricSummary,
  };
}

module.exports = { getDashboardStats };
