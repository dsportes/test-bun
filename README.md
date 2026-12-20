# starter-bun

Starter de tests,
- soit d'un script TS,
- soit d'opérations d'un serveur.

### Script TS
Fichier `/src/index.ts`.

### Opération d'un serveur:
Port de l'URL d'appel dans `/src/configs.ts` ainsi que le mode `https`.
- dans ce dernier cas placer les `cert.pem` et `key.pem` dans `/cert`

#### GET / POST supportés:
- GET: /favicon.ico
- GET: /robots.txt
- GET: /ping
- POST: /op
  - le **body** contient l'objet des arguments sérialisé par msgpack.
  - le résultat est l'objet `this.result` de l'opération testée.

Les opérations à tester sont:
- à écrire dans une classe qui hérite de `AOperation` avec deux méthodes `init()` et `async run()`
- l'objet `result` de l'opération est le résultat à rendre.
- des exceptions peuvent être levées (classe `AppExc`).
- chaque classe opération DOIT S'ENREGISTRER.
- le script `/src/server.ts` DOIT importer chacun des fichiers ayant une classe enregistrée.

    Dans /src/operations/test
    import { AOperation, register } from '../src-fw/base'
    register('test', class OpTest extends AOperation {
      constructor() { super() }
      override init () { ... }
      override async run () { ... }
    })

    Dans /src/servers.ts
    // Enregistrement des opérations
    import { } from './operations/test'

### CLI

`npm run run`
- exécute `/src/index.ts`

`npm run debug`
- debug de `/src/index.ts`
- launch.json `Run File`

`npm run server`
- debug du serveur
- launch.json `Attach Bun`

`bun build`
Devrait produire une build
