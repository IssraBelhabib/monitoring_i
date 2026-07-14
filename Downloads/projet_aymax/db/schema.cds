namespace monitoring;

// ─── Types énumérés ───────────────────────────────────────────────

type InterfaceStatus    : String enum { ACTIVE; INACTIVE; ERROR; }
type AdapterType        : String enum { IDOC; SOAP; REST; HTTP; JMS; FILE; RFC; OTHER; }
type ChannelDirection   : String enum { SENDER; RECEIVER; }
type ChannelState       : String enum { STARTED; STOPPED; ERROR; }
type MessageStatus      : String enum { SUCCESSFUL; ERROR; SCHEDULED; PENDING; CANCELED; }
type QualityOfService   : String enum { BE; EO; EOIO; }
type LogLevel           : String enum { INFO; WARNING; ERROR; }
type CertificateStatus  : String enum { VALID; EXPIRING_SOON; EXPIRED; }
type IncidentSeverity   : String enum { LOW; MEDIUM; HIGH; CRITICAL; }
type IncidentStatus     : String enum { OPEN; IN_PROGRESS; RESOLVED; CLOSED; }
type IncidentSource     : String enum { AUTO; MANUAL; }
type NotificationEntity : String enum { MESSAGE; CHANNEL; CERTIFICATE; INTERFACE; }
type NotificationChannel: String enum { EMAIL; IN_APP; }
type MetricType         : String enum { ERROR_RATE; VOLUME; LATENCY; }
type MetricPeriod       : String enum { HOUR; DAY; WEEK; }

// ─── Entités métier ───────────────────────────────────────────────

entity Interfaces {
  key ID               : UUID;
      name             : String(200);
      namespace        : String(200);
      senderComponent  : String(100);
      receiverComponent: String(100);
      senderParty      : String(100);
      receiverParty    : String(100);
      senderInterface  : String(200);
      receiverInterface: String(200);
      status           : InterfaceStatus default 'ACTIVE';
      lastMessageAt    : Timestamp;
      errorRate24h     : Decimal(5, 2);
      messageCount24h  : Integer;
      collectedAt      : Timestamp;

      channels         : Composition of many Channels
                           on channels.interface = $self;
      messages         : Association to many Messages
                           on messages.interface = $self;
      incidents        : Association to many Incidents
                           on incidents.interface = $self;
      metrics          : Association to many DashboardMetrics
                           on metrics.interface = $self;
}

entity Channels {
  key ID          : UUID;
      channelId   : String(200);
      adapterType : AdapterType;
      direction   : ChannelDirection;
      component   : String(100);
      party       : String(100);
      state       : ChannelState default 'STOPPED';
      lastError   : String(1000);
      lastErrorAt : Timestamp;
      collectedAt : Timestamp;

      interface   : Association to Interfaces;

      messagesAsSender   : Association to many Messages
                             on messagesAsSender.senderChannel = $self;
      messagesAsReceiver : Association to many Messages
                             on messagesAsReceiver.receiverChannel = $self;
      incidents          : Association to many Incidents
                             on incidents.channel = $self;
      certificates       : Association to many Certificates
                             on certificates.channel = $self;
}

entity Messages {
  key ID               : UUID;
      messageId        : String(100) @title: 'PO Message ID';
      status           : MessageStatus;
      qualityOfService : QualityOfService;
      startedAt        : Timestamp;
      endedAt          : Timestamp;
      durationMs       : Integer;
      senderParty      : String(100);
      receiverParty    : String(100);
      senderComponent  : String(100);
      receiverComponent: String(100);
      errorCategory    : String(200);
      errorText        : String(2000);
      payloadSize      : Integer;
      collectedAt      : Timestamp;

      interface        : Association to Interfaces;
      senderChannel    : Association to Channels;
      receiverChannel  : Association to Channels;

      logs             : Composition of many MessageLogs
                           on logs.message = $self;
      incident         : Association to Incidents
                           on incident.message = $self;
}

entity MessageLogs {
  key ID        : UUID;
      sequence  : Integer;
      stepName  : String(200);
      logLevel  : LogLevel;
      timestamp : Timestamp;
      category  : String(200);
      text      : String(4000);
      stackTrace: LargeString;

      message   : Association to Messages;
}

entity Certificates {
  key ID              : UUID;
      alias           : String(200);
      subjectDN       : String(500);
      issuerDN        : String(500);
      validFrom       : Date;
      validTo         : Date;
      status          : CertificateStatus;
      daysUntilExpiry : Integer;
      keystoreView    : String(100);
      collectedAt     : Timestamp;

      channel         : Association to Channels;
      incidents       : Association to many Incidents
                          on incidents.certificate = $self;
}

entity Incidents {
  key ID             : UUID;
      title          : String(200);
      description    : LargeString;
      severity       : IncidentSeverity;
      status         : IncidentStatus default 'OPEN';
      source         : IncidentSource;
      byNowTicketId  : String(100);
      createdAt      : Timestamp @cds.on.insert: $now;
      resolvedAt     : Timestamp;
      createdBy      : String(100);
      assignedTo     : String(100);
      assignedAt     : Timestamp;

      message        : Association to Messages;
      interface      : Association to Interfaces;
      channel        : Association to Channels;
      certificate    : Association to Certificates;

      activities     : Composition of many IncidentActivities
                         on activities.incident = $self;
      aiSuggestions  : Composition of many AISuggestions
                         on aiSuggestions.incident = $self;
      similarFrom    : Association to many AISuggestions
                         on similarFrom.similarIncident = $self;
}

type IncidentActivityType : String enum {
  COMMENT; TAKE_OWNERSHIP; ASSIGN; RESOLVE; REOPEN; STATUS_CHANGE; CREATE;
}

entity IncidentActivities {
  key ID         : UUID;
      activityType : IncidentActivityType default 'COMMENT';
      text       : LargeString;
      author     : String(100);
      createdAt  : Timestamp @cds.on.insert: $now;

      incident   : Association to Incidents;
}

entity AISuggestions {
  key ID                : UUID;
      errorSignature    : String(500);
      suggestedSolution : LargeString;
      confidence        : Decimal(3, 2);
      model             : String(50);
      createdAt         : Timestamp @cds.on.insert: $now;
      acceptedByUser    : Boolean default false;

      incident          : Association to Incidents;
      similarIncident   : Association to Incidents;
}

entity NotificationRules {
  key ID         : UUID;
      name       : String(200);
      entityType : NotificationEntity;
      condition  : String(500);
      channel    : NotificationChannel;
      recipients : String(500);
      active     : Boolean default true;

      notifications : Association to many Notifications
                        on notifications.rule = $self;
}

entity Notifications {
  key ID        : UUID;
      title     : String(200);
      body      : LargeString;
      severity  : IncidentSeverity;
      read      : Boolean default false;
      createdAt : Timestamp @cds.on.insert: $now;

      rule        : Association to NotificationRules;
      interface   : Association to Interfaces;
      channel     : Association to Channels;
      certificate : Association to Certificates;
      message     : Association to Messages;
      incident    : Association to Incidents;
}

entity DashboardMetrics {
  key ID          : UUID;
      metricType  : MetricType;
      period      : MetricPeriod;
      timestamp   : Timestamp;
      value       : Decimal(10, 2);
      count       : Integer;

      interface   : Association to Interfaces;
}

/** État de la dernière synchro PO (singleton ID = MAIN) */
entity SyncStatus {
  key ID                      : String(10);
      lastSyncAt              : Timestamp;
      mode                    : String(20);
      lastAutoIncidents       : Integer default 0;
      lastUnreadNotifications : Integer default 0;
      lastError               : String(1000);
      autoPollEnabled         : Boolean default true;
      autoPollIntervalSec     : Integer default 120;
}
