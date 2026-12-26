# Gradia

Déploiement progressif sur Kubernetes : une nouvelle version reçoit d'abord une petite partie du trafic, elle est mesurée, puis le déploiement avance ou revient en arrière.

**Site et démo simulée :** https://gradia-progressive-delivery.vercel.app

Projet DevOps et Cloud Computing, réalisé sur un cluster Azure Kubernetes Service (AKS) de 2 nœuds.

![Architecture de Gradia](dashboard/web/public/architecture.webp)

## Ce que fait le projet

- **Canary** : la version V2 reçoit 5, 20, 50 puis 100 % du trafic. Argo Rollouts change les poids, Istio répartit les requêtes.
- **Blue/Green** : V2 démarre à côté de V1, se teste à part, puis remplace V1 en une bascule.
- **Dashboard** : il affiche les versions, le trafic, les erreurs et la latence, et permet de promouvoir ou d'interrompre un déploiement.

## Essais sur le cluster réel

Mesures relevées pendant l'enregistrement de la [vidéo de démonstration](dashboard/web/public/demo.mp4) (3 minutes, sans son).

| Essai | Mesure |
|---|---|
| Blue/Green, bascule vers V2 | 20 réponses sur 20 viennent de V2 |
| Blue/Green, retour vers V1 | 20 réponses sur 20 viennent de V1 |
| Canary sain, quatre paliers | 0 erreur sur 400 requêtes |
| V2 défectueuse à 20 % du trafic | 9 erreurs sur 200 requêtes (4,5 %) |
| Après l'interruption | 0 erreur sur 200 requêtes |

Un essai précédent, fait en ligne de commande, a donné 6 erreurs sur 200 pendant la panne, puis 0 sur 200 après l'interruption :

![Mesure des erreurs pendant la panne](docs/captures/canary-erreurs.png)
![Retour à V1 après l'interruption](docs/captures/canary-abort.png)

Dans ces deux essais, l'interruption a été lancée manuellement.

## Contenu du dépôt

| Dossier | Contenu |
|---|---|
| `kubernetes/canary` | Rollout Canary, services, Gateway et VirtualService Istio |
| `kubernetes/blue-green` | Rollout Blue/Green et services |
| `kubernetes/dashboard` | Déploiement du dashboard avec des droits limités aux deux Rollouts |
| `scripts` | Fonctions PowerShell de mesure du trafic et des erreurs |
| `dashboard` | Dashboard et site web (TypeScript, React, Express) |

Le code de l'API et la configuration de Prometheus ne sont pas dans ce dépôt.

## Lancer la démo en local

Node.js 22 ou plus récent est nécessaire.

```bash
cd dashboard
npm ci
npm run build
npm start
```

Ouvrir ensuite http://localhost:4000. Le mode « Démonstration » fonctionne sans cluster. Le mode « Cluster réel » est décrit dans [dashboard/README.md](dashboard/README.md).

## Équipe

| Membre | Partie |
|---|---|
| Aya Haiti | Cluster AKS, Argo Rollouts, Istio, Canary et Blue/Green, essais de panne, dashboard |
| Salma N. | API FastAPI, images Docker, intégration continue |
| Hasnae E. | Prometheus et analyse automatique des métriques |
