# Méthodologie de développement et de release

## Flux de travail

```text
session/<sujet>
  → validations locales et build Xcode
  → PR vers develop
  → tests, déploiement Supabase development et E2E Maestro
  → PR develop vers main
  → approbation de la release production
  → déploiement Supabase production et build Xcode Cloud
  → distribution TestFlight
```

`develop` sert à l’intégration et à la validation continue. `main` sert à la release production. Les branches `develop` et `main` doivent être protégées dans GitHub : pas de push direct, pas de force push et une revue requise.

Les tags `v*` ne déclenchent pas de build de production dans le workflow actuel. EAS ne doit pas être utilisé en parallèle pour produire une version iOS de production ; Xcode Cloud est la seule voie iOS de release.

## 1. Préparer l’environnement

La version de Node.js est définie dans `.nvmrc` et vaut actuellement `22`, car les packages Supabase du lockfile exigent Node.js 22 ou supérieur. Les workflows GitHub Actions et le script Xcode Cloud utilisent cette même version.

```bash
npm ci
npx pod-install
```

Le script `ios/ci_scripts/ci_post_clone.sh` utilise la version de CocoaPods inscrite dans `ios/Podfile.lock` et lance `pod install --deployment`. En local, utiliser la même version de CocoaPods que celle du lockfile.

`expo prebuild` n’est pas une étape systématique. Il ne faut le lancer que pour appliquer intentionnellement une configuration Expo ou un config plugin, après avoir vérifié les changements Git. Éviter `--clean` sauf régénération native complète assumée.

## 2. Valider un changement

Avant d’ouvrir une PR :

```bash
npm run lint
npx tsc --noEmit
npm test
```

Les tests Jest ne doivent plus être exécutés avec `--passWithNoTests` sur les branches protégées : une absence de tests doit faire échouer le contrôle.

Ouvrir ensuite `ios/Quotex.xcworkspace` dans Xcode, sélectionner le scheme partagé `Quotex` et un simulateur, puis lancer **Product → Build**. Une archive locale peut être produite avec la signature Apple de développement appropriée.

Il n’existe pas actuellement de target XCTest native dans le projet. Les contrôles automatiques sont Jest, le build iOS et les E2E Android Maestro ; une target XCTest devra être ajoutée séparément si des tests natifs sont nécessaires.

## 3. Intégrer sur `develop`

Créer une branche depuis `develop` à jour, pousser les commits ciblés et ouvrir une PR vers `develop`.

La CI s’exécute sur les PR vers `develop` et `main`. Après la fusion dans `develop`, le push déclenche :

- lint, TypeScript et Jest ;
- le déploiement Supabase dans l’environnement GitHub `development` ;
- les E2E Android Maestro contre le backend de développement.

Maestro est épinglé à la version `2.6.1`. Les E2E ne sont pas lancés automatiquement sur `main`, car ce workflow utilise volontairement les secrets de développement. Un build de développement EAS reste disponible uniquement via `workflow_dispatch`.

## 4. Promouvoir vers `main`

Ouvrir une PR de `develop` vers `main` après validation sur `develop`. Vérifier les migrations Supabase, les Edge Functions et les changements inclus avant la fusion.

Après la fusion, le push sur `main` déclenche :

- les tests GitHub Actions ;
- le déploiement Supabase dans l’environnement `production` ;
- le workflow Xcode Cloud si celui-ci est configuré sur cette branche.

L’environnement GitHub `production` doit exiger des réviseurs. Le déploiement de production ne doit pas être considéré comme validé sans cette approbation et sans les tests de release réussis.

## 5. Build iOS avec Xcode Cloud

Dans **App Store Connect → Xcode Cloud**, configurer le workflow pour :

- démarrer sur chaque push de `main` ;
- utiliser le scheme partagé `Quotex` ;
- archiver la configuration `Release` ;
- utiliser la signature automatique et le profil de distribution App Store ;
- distribuer automatiquement les archives au groupe TestFlight souhaité.

Le script `ios/ci_scripts/ci_post_clone.sh` :

- installe Node.js selon `.nvmrc` ;
- installe les dépendances JavaScript avec `npm ci` ;
- installe la version de CocoaPods indiquée dans `Podfile.lock` ;
- applique `CI_BUILD_NUMBER` à `CURRENT_PROJECT_VERSION` dans le projet Xcode.

`Info.plist` utilise `$(MARKETING_VERSION)` et `$(CURRENT_PROJECT_VERSION)`. La version marketing actuelle est `1.0.0` dans `app.json` et dans le projet Xcode. Pour préparer une nouvelle version App Store, mettre à jour ces deux emplacements de manière cohérente ; le numéro de build est fourni par Xcode Cloud.

Les bundle IDs sont séparés :

- Debug : `com.quotex.mobile.dev` ;
- Release : `com.quotex.mobile`.

La signature utilise `CODE_SIGN_STYLE = Automatic`. Le fichier `Quotex.entitlements` est utilisé en Debug avec `aps-environment = development` ; `Quotex.Release.entitlements` est utilisé en Release avec `aps-environment = production`.

## 6. Configurations externes restantes

Ces réglages ne peuvent pas être appliqués depuis le dépôt :

- **GitHub → Branches** : protéger `develop` et `main`, exiger une PR, une revue et le check `Run Tests`.
- **GitHub → Environments** : créer `development` et `production`, configurer `SUPABASE_PROJECT_REF`, `SUPABASE_ACCESS_TOKEN` et `SUPABASE_DB_PASSWORD`, avec approbation requise pour `production`.
- **App Store Connect → Xcode Cloud** : connecter le dépôt, sélectionner `main`, le scheme `Quotex`, la signature de distribution et le groupe TestFlight.
- **TestFlight** : vérifier que le build apparaît avec une version et un numéro de build uniques.

Ne pas lancer `prebuild --clean` sans avoir vérifié et sauvegardé les personnalisations natives.
