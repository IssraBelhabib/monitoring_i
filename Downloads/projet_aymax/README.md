# PO Monitoring — Supervision SAP PO 7.5

Application de supervision développée **localement** avec des données mock.
L'intégration SAP PO se branche plus tard via le connecteur abstrait.

## Prérequis

- Node.js 20+
- npm

## Démarrage local

```bash
npm install
npm run deploy
npm start
```

- **Page d'accueil** : [http://localhost:4004](http://localhost:4004) → redirige vers l'app
- **Application UI5 (MVC)** : [http://localhost:4004/monitoring/webapp/index.html](http://localhost:4004/monitoring/webapp/index.html)
- **Service OData (API JSON — ne pas ouvrir dans le navigateur)** : `/monitoring/Interfaces`, `/monitoring/Messages`, etc.

### Endpoints utiles

| URL | Description |
|-----|-------------|
| `/monitoring/$metadata` | Métadonnées OData |
| `/monitoring/Interfaces` | Interfaces PO mock |
| `/monitoring/Messages?$filter=status eq 'ERROR'` | Messages en erreur |
| `/monitoring/Certificates?$filter=status eq 'EXPIRING_SOON'` | Certificats à renouveler |
| `/monitoring/Incidents` | Incidents ouverts |

### Simuler une synchro PO

```bash
curl -X POST http://localhost:4004/monitoring/syncFromPO
```

En mode local, cela met à jour les timestamps `collectedAt`.

## Structure du projet

```
db/
  schema.cds              # Modèle de données (9 entités)
  data/                   # Données mock CSV
srv/
  monitoring-service.cds  # Service OData exposé
  monitoring-service.js   # Handler syncFromPO
  lib/
    po-connector.js       # Abstraction local ↔ SAP
app/monitoring/webapp/    # UI SAPUI5 (MVC)
  manifest.json           # Config app + routing + modèle OData
  model/                  # Modèles JSON + formatters
  view/                   # Vues XML
  controller/             # Contrôleurs JS
```

## Données mock

3 interfaces, 6 canaux, 4 messages (dont 1 erreur), 3 certificats (dont 1 expirant), 2 incidents.

Scénarios couverts :
- IDoc Order-to-Cash (succès)
- SOAP Invoice (succès, certificat expirant)
- REST HR Sync (canal en erreur, incident auto)

## Intégration SAP (plus tard)

1. Développer `srv/lib/sap/po-client.js` — appels aux API PO via ABAP
2. Définir `PO_CONNECTOR_MODE=sap` dans `.env`
3. Configurer les credentials SAP dans `.env`

Le reste de l'app (modèle CAP, service OData, UI Fiori) ne change pas.

## Assistant IA

Mode **mock** par défaut — analyse les erreurs et propose des solutions basées sur une base de connaissances PO.

### Tester
1. **Messages** → filtre erreurs → ouvrir `BTSID-20260713-00002`
2. Cliquer **Analyser avec l'IA**
3. La suggestion s'affiche (timeout HTTP, 87% confiance)
4. **Accepter** ou **Voir l'incident**

### Créer un incident manuellement
1. **Incidents** → **Créer incident**
2. Renseigner titre, description, sévérité
3. Lier optionnellement un message en erreur ou un certificat à risque
4. Depuis un **message en erreur** sans incident : bouton **Signaler incident**

### Détail canal
1. **Canaux** → cliquer sur `REST_Sender_SF` (état ERROR)
2. Voir l'erreur, les messages liés et l'incident HR auto
3. **Voir l'interface** ou **Signaler incident** si aucun incident ouvert

### Détail certificat
1. **Certificats** → cliquer sur `po_ssl_tax_gov` (expire bientôt)
2. Voir les dates, le keystore, le canal lié et l'incident auto
3. **Signaler incident** si aucun incident ouvert

### Export CSV
1. **Messages** → filtre Erreurs → **Exporter CSV** → fichier `po_erreurs_….csv`
2. **Incidents** → **Exporter CSV** (respecte le filtre Ouverts / Tous / Résolus)
3. **Certificats** → **Exporter à risque**
4. **Dashboard** → menu **Exporter** → erreurs, incidents ouverts ou certificats

Format : UTF-8 avec BOM, séparateur `;` (compatible Excel FR). Max 500 lignes.

### Incidents auto (synchro)
À chaque **Synchro PO**, le moteur crée des incidents `source=AUTO` s’il n’existe pas déjà un incident ouvert / en cours pour la même entité :

| Déclencheur | Règle |
|-------------|--------|
| Message `ERROR` | 1 incident par message |
| Canal `ERROR` | 1 incident par canal (sauf si déjà lié à un incident ouvert) |
| Certificat ≤ 7 j ou expiré | 1 incident par certificat |

Exemple : le certificat `po_ssl_legacy_erp` (EXPIRED) reçoit un incident à la 1ʳᵉ synchro.

### Polling & dernière synchro
- **Polling serveur** : synchro automatique toutes les **120 s** (configurable)
- Indicateur dans le shell : *Dernière synchro : Il y a X min · auto 120s*
- Bouton **Synchro PO** désactivé pendant une synchro en cours
- L’UI rafraîchit le statut toutes les 15 s ; si une synchro auto a tourné, dashboard / notifs se mettent à jour

```env
SYNC_POLL_INTERVAL_SEC=120   # intervalle polling (min 30)
SYNC_AUTO_POLL=false         # désactiver le polling auto
```

Après modification du modèle : `npm run deploy` puis `npm start`.

### Workflow incident
1. **Incidents** → ouvrir un incident OPEN
2. **Prendre en charge** → statut `IN_PROGRESS`, assigné à `EXPLOITANT`
3. Ajouter un **commentaire** dans la timeline
4. **Résoudre** (confirmation) — ou **Rouvrir** un incident résolu

Utilisateur local : variable `MONITORING_USER` (défaut `EXPLOITANT`).

### Activer Anthropic (optionnel)
```env
AI_PROVIDER=anthropic
ANTHROPIC_API_KEY=sk-ant-...
```

## Roadmap

| Étape | Statut |
|-------|--------|
| 1. Modèle CAP + données mock | ✅ |
| 2. Service OData local | ✅ |
| 3. UI Fiori (dashboard) | ✅ MVC freestyle |
| 4. Navigation métier (drill-down) | ✅ |
| 5. Notifications + métriques | ✅ |
| 6. Assistant IA (mock + Anthropic) | ✅ |
| 7. Recherche intelligente + stats dashboard | ✅ |
| 8. Création manuelle d'incidents | ✅ |
| 9. Détail canal (messages, incidents, certificats) | ✅ |
| 10. Détail certificat (incidents, canal lié) | ✅ |
| 11. Export / reporting CSV | ✅ |
| 12. Incidents auto à la synchro | ✅ |
| 13. Polling + dernière synchro | ✅ |
| 14. Workflow incident (assignation, commentaires) | ✅ |
| 15. Connecteur SAP PO réel | Quand accès dispo |
