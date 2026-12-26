# A lancer au debut de chaque seance :  . .\scripts\session.ps1
$V1 = "v1-55bc0130065bf0fd4b7394c1f26d13060a2cbb09"
$V2 = "v2-55bc0130065bf0fd4b7394c1f26d13060a2cbb09"
$NS = "progressive-delivery"
$IP = kubectl get svc istio-ingressgateway -n istio-system -o jsonpath='{.status.loadBalancer.ingress[0].ip}'

# Appelle un Service depuis l'interieur du cluster (Blue/Green)
function Test-Svc($svc) { kubectl run "curl-$(Get-Random)" --rm -i --restart=Never --image=curlimages/curl:8.10.1 -n $NS -- curl -s "http://$svc/version" }

# 100 requetes sur /version via la gateway Istio : repartition v1 / v2
function Measure-Traffic($n = 100) { 1..$n | ForEach-Object { (Invoke-RestMethod "http://$IP/version").version } | Group-Object | Select-Object Name, Count }

# 100 requetes sur /demo : nombre de succes et d'erreurs 500
function Measure-Errors($n = 100) {
  $ok = 0; $ko = 0
  1..$n | ForEach-Object { try { Invoke-RestMethod "http://$IP/demo" -TimeoutSec 5 | Out-Null; $ok++ } catch { $ko++ } }
  [pscustomobject]@{ Succes = $ok; Erreurs = $ko }
}

# Poids appliques par Argo Rollouts dans le VirtualService (stable canary)
function Show-Weights { kubectl get virtualservice api-vs -n $NS -o jsonpath='{.spec.http[0].route[*].weight}'; "" }

"V1 = $V1"; "V2 = $V2"; "IP publique = $IP"
