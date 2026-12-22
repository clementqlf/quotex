# Directives pour les agents IA

Si vous êtes une IA (Claude, Antigravity, Copilot, etc.) et que vous contribuez à Quotex, lisez et respectez les règles suivantes. Elles complètent les références du projet [architecture.md](./architecture.md) et [claude.md](./claude.md).

## 1. Philosophie de développement

- **KISS (Keep It Simple, Stupid)** : privilégiez la lisibilité et la simplicité. Évitez les abstractions prématurées et les architectures inutilement complexes.
- **Offline-first** : concevez chaque interaction avec les données pour fonctionner hors ligne, avec une gestion cohérente du cache et de la synchronisation.
- **Audit chirurgical** : ne faites pas de refactoring cosmétique ni de modifications globales sans nécessité. Chaque changement doit corriger un problème identifié, apporter un gain de performance mesurable ou implémenter une fonctionnalité validée.
- **Typage strict** : n'utilisez pas `any`. Préférez des types précis, en particulier les types Supabase générés dans `src/shared/types/database.ts`.

## 2. Gestion de l'état

- **État serveur (Supabase)** : utilisez obligatoirement TanStack Query. Ne stockez pas de données serveur dans Zustand ni dans des états locaux complexes.
- **État d'interface** : réservez Zustand à l'état global de l'application (par exemple l'authentification ou le thème). Pour l'état local, préférez `useState` ou `useReducer`.
- **Prop drilling** : évitez de transmettre des props à travers de nombreux niveaux. Utilisez la Context API pour l'injection de dépendances, pas comme store général.

## 3. Performances et rendu mobile

- **Listes** : utilisez `@shopify/flash-list` plutôt que `FlatList`.
- **Images distantes** : privilégiez le composant `Image` de `expo-image` pour son cache performant.
- **Mémoïsation** : n'ajoutez `useMemo` ou `useCallback` que lorsqu'un problème de performance réel le justifie, par exemple des re-renders coûteux affectant le thread UI.

## 4. Correctifs durables et bonnes pratiques

- **Corrigez la cause racine** : choisissez une solution robuste et résiliente, conçue pour rester fiable à long terme. Évitez les contournements fragiles, les valeurs codées en dur non justifiées et les correctifs qui masquent les erreurs.
- **Préservez les contrats existants** : tenez compte des données persistées, des utilisateurs hors ligne, des synchronisations en attente et des interfaces déjà utilisées. Signalez et maîtrisez toute évolution incompatible.
- **Gérez les cas d'échec** : traitez explicitement les erreurs, les entrées invalides, les états réseau et les cas limites. Ne transformez pas un échec en résultat ayant l'apparence d'un succès.
- **Respectez la sécurité et l'intégrité des données** : appliquez les contrôles au bon niveau, protégez les données et privilégiez les contraintes et validations adaptées à la source de vérité.
- **Validez le comportement** : ajoutez ou adaptez des tests ciblés pour les changements de comportement et exécutez les vérifications pertinentes. Ne vous contentez pas d'une solution qui compile si le comportement attendu n'est pas vérifié.
- **Restez cohérent avec le projet** : réutilisez les composants, helpers, conventions et dépendances existants. N'ajoutez pas de dépendance ou d'abstraction sans besoin démontré.

## 5. Processus de modification

1. **Évaluez l'ampleur du changement** : si une modification implique de réécrire plus de 20 % d'un fichier existant, signalez-le à l'utilisateur avant de modifier ce fichier.
2. **Consultez les références locales** : avant toute modification structurante, lisez [architecture.md](./architecture.md) et [claude.md](./claude.md).
3. **Justifiez les changements importants** : expliquez brièvement la raison technique et le problème résolu.
4. **Préservez le code stable** : ne modifiez pas une partie qui fonctionne et respecte les principes du projet sans nécessité liée à la demande.
5. **Vérifiez les changements** : exécutez les tests, le lint ou les vérifications appropriées à la portée du changement et signalez clairement les résultats.
