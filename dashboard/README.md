# Dashboard Gradia

Interface web pour visualiser et piloter les Rollouts `api-canary` et `api-bluegreen` du projet.

- **Démonstration** : simulation en mémoire des mêmes manifestes, sans cluster.
- **Cluster réel** : lit et pilote le cluster de votre contexte `kubectl` courant. Aucune donnée simulée n'y est mélangée.

## Lancer (PowerShell, Node.js 22 ou plus)

```powershell
npm ci
npm run build
npm start
```

Ouvrir http://localhost:4000. Arrêt : `Ctrl+C`.

Développement avec rechargement automatique : `npm run dev`, puis http://localhost:5173.

## Tester

```powershell
npm test            # moteur de démonstration + client Kubernetes contre un faux cluster
npm run typecheck
npm run start:fake  # interface « Cluster réel » branchée sur le faux cluster : http://localhost:4001
```

## Utiliser le vrai cluster AKS

```powershell
az aks start --resource-group rg-progressive-delivery --name aks-progressive
kubectl config use-context aks-progressive
npm start
```

Choisir « Cluster réel » en haut à droite. Chaque action demande de saisir le nom du Rollout.
Le cluster est facturé tant qu'il tourne ; l'arrêter ensuite avec `az aks stop` (mêmes paramètres).

## Correspondance avec le projet

| Interface | Source en mode réel |
|---|---|
| État, paliers, versions | `Rollout` et `ReplicaSet` |
| Répartition du trafic | poids du VirtualService `api-vs` |
| Débit, erreurs, latence | `/metrics` de chaque pod (Prometheus n'est pas requis) |
| CPU et mémoire | metrics-server |
| Requêtes de test | Ingress Gateway (Canary) ; Services `bg-*` (Blue/Green) |
| Promouvoir, interrompre, restaurer | mêmes modifications que le plugin `kubectl argo rollouts` |

Limites voulues :
- Le curseur suit les paliers du Rollout (5, 20, 50, 100 %) et ne recule pas : Argo Rollouts est seul maître des poids.
- L'API n'indique pas quel pod répond ; l'animation réelle s'arrête donc au Service.
- La version est inconnue pour une réponse en erreur si l'API ne la renvoie pas ; le taux d'erreur par version vient alors de `/metrics`.
- La suppression de pod n'existe qu'en démonstration, où l'arrêt des anciens pods est raccourci de 30 à 10 s.
- Sur le cluster AKS, le Rollout `api-canary` utilise une pause d'une minute après 5 %, puis l'`AnalysisTemplate` `api-canary-slo` (Prometheus) après 20 % et 50 %. Le dashboard affiche ses mesures. Chaque analyse attend 5 minutes et exige au moins 20 requêtes sur V2, moins de 1 % d'erreurs et un p95 sous 300 ms.
- Ces analyses ne mesurent que les requêtes de V2 : pour une démonstration parlante, V1 doit être la version stable.
- Le garde-fou SLO est une fonction du dashboard. Il complète l'`AnalysisTemplate`, sans la remplacer.
- Revenir en arrière en Blue/Green peut être immédiat, sans preview, si les pods de la version précédente tournent encore.
- Juste après `az aks start`, Windows peut garder l'ancienne adresse introuvable (`ENOTFOUND`). Attendre un peu ou lancer `ipconfig /flushdns`.

## Variables d'environnement

| Variable | Rôle | Défaut |
|---|---|---|
| `DASHBOARD_PORT`, `DASHBOARD_HOST` | écoute | `4000`, `127.0.0.1` |
| `DASHBOARD_TOKEN` | jeton exigé pour agir sur le cluster ; obligatoire hors de `localhost` | aucun |
| `READ_ONLY` | `true` : interdit toute action réelle | `false` |
| `KUBECONFIG`, `KUBE_CONTEXT` | accès au cluster | `~/.kube/config`, contexte courant |
| `GATEWAY_URL` | adresse de la Gateway si aucune IP publique (Minikube) | détectée |

## Conteneur et déploiement dans le cluster

```powershell
docker build -t <votre-compte>/progressive-dashboard:1.0.0 .
docker push <votre-compte>/progressive-dashboard:1.0.0
```

Indiquer cette image dans `../kubernetes/dashboard/kustomization.yaml`, puis :

```powershell
kubectl apply -k ../kubernetes/dashboard
kubectl create secret generic dashboard-token -n progressive-dashboard --from-literal=token=<jeton-long-et-aleatoire>
kubectl rollout restart deployment/dashboard -n progressive-dashboard
kubectl port-forward -n progressive-dashboard svc/dashboard 4000:80
```

Sans le Secret, le mode réel reste en lecture seule. Le ServiceAccount ne peut modifier que les deux Rollouts du projet.
