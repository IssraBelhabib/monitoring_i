using { monitoring as db } from '../db/schema';

@path: '/monitoring'
service MonitoringService {

  @readonly entity Interfaces         as projection on db.Interfaces;
  @readonly entity Channels           as projection on db.Channels;
  @readonly entity Messages           as projection on db.Messages;
  @readonly entity MessageLogs        as projection on db.MessageLogs;
  @readonly entity Certificates       as projection on db.Certificates;

  entity Incidents                    as projection on db.Incidents;
  entity IncidentActivities           as projection on db.IncidentActivities;
  entity AISuggestions                as projection on db.AISuggestions;
  entity NotificationRules            as projection on db.NotificationRules;
  entity Notifications                as projection on db.Notifications;
  @readonly entity DashboardMetrics   as projection on db.DashboardMetrics;
  @readonly entity SyncStatus         as projection on db.SyncStatus;

  action syncFromPO() returns {
    interfaces           : Integer;
    channels             : Integer;
    messages             : Integer;
    certificates         : Integer;
    unreadNotifications  : Integer;
    autoIncidentsCreated : Integer;
    autoIncidentsMessages: Integer;
    autoIncidentsChannels: Integer;
    autoIncidentsCertificates: Integer;
    mode                 : String;
    syncedAt             : Timestamp;
    skipped              : Boolean;
  };

  action getSyncStatus() returns {
    lastSyncAt              : Timestamp;
    mode                    : String;
    lastAutoIncidents       : Integer;
    lastUnreadNotifications : Integer;
    lastError               : String;
    autoPollEnabled         : Boolean;
    autoPollIntervalSec     : Integer;
    syncing                 : Boolean;
  };

  action markAllNotificationsRead() returns { updated : Integer };

  type SearchHit {
    entityType : String;
    entityId   : UUID;
    title      : String;
    subtitle   : String;
    detail     : String;
    score      : Integer;
  }

  type StatusStat {
    status  : String;
    count   : Integer;
    percent : Decimal(5, 2);
  }

  type StateStat {
    state   : String;
    count   : Integer;
    percent : Decimal(5, 2);
  }

  type SeverityStat {
    severity : String;
    count    : Integer;
  }

  type InterfaceRank {
    interfaceId : UUID;
    name        : String;
    errorRate   : Decimal(5, 2);
    volume      : Integer;
  }

  type MetricSummary {
    metricType : String;
    avgValue   : Decimal(10, 2);
    maxValue   : Decimal(10, 2);
  }

  action search(query: String) returns {
    results : array of SearchHit;
    total   : Integer;
    query   : String;
  };

  action getDashboardStats() returns {
    successRate        : Decimal(5, 2);
    globalErrorRate    : Decimal(5, 2);
    avgLatencyMs       : Integer;
    totalMessages      : Integer;
    totalMessages24h   : Integer;
    activeChannels     : Integer;
    stoppedChannels    : Integer;
    errorChannels      : Integer;
    openIncidents      : Integer;
    certsValid         : Integer;
    certsAtRisk        : Integer;
    messagesByStatus   : array of StatusStat;
    channelsByState    : array of StateStat;
    incidentsBySeverity: array of SeverityStat;
    topErrorInterfaces : array of InterfaceRank;
    metricSummary      : array of MetricSummary;
  };

  action suggestSolution(messageId: UUID) returns {
    suggestionId      : UUID;
    incidentId          : UUID;
    suggestedSolution   : LargeString;
    confidence          : Decimal(3, 2);
    model               : String;
    similarFound        : Boolean;
    errorSignature      : String;
    cached              : Boolean;
  };

  action suggestSolutionForIncident(incidentId: UUID) returns {
    suggestionId      : UUID;
    incidentId          : UUID;
    suggestedSolution   : LargeString;
    confidence          : Decimal(3, 2);
    model               : String;
    similarFound        : Boolean;
    errorSignature      : String;
    cached              : Boolean;
  };

  action takeOwnership(incidentId: UUID, assignee: String) returns {
    incidentId : UUID;
    assignedTo : String;
    status     : String;
  };

  action addIncidentComment(incidentId: UUID, text: String) returns {
    activityId : UUID;
    incidentId : UUID;
    author     : String;
  };

  action resolveIncident(incidentId: UUID, comment: String) returns {
    incidentId : UUID;
    status     : String;
    resolvedAt : Timestamp;
  };

  action reopenIncident(incidentId: UUID, comment: String) returns {
    incidentId : UUID;
    status     : String;
  };
}
