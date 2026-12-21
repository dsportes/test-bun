import { encode, decode } from '@msgpack/msgpack'

import Log from './log'
import { DocStatus, $Document } from './document'
import { DocClass } from './schema'
import { type Row, AppExc, type SrvStatus } from './base'
import { Operation } from './operation'
import { Registry } from './registry'


export type CacheEntry = {
  lru: number // last recent use
  time: number // time lecture
  row: Row
}

const cloneRow = (src: Row) : Row => {
  const r: Row = { pk: src.pk, v: src.v,
    data: src.data ? new Uint8Array(src.data) : null }
  if (src._org) r._org = src._org
  if (src.deleted) r.deleted = true
  if (src.maxLife) r.maxLife = src.maxLife
  return r
}

const assertKO = (src: string, op: any, args: string[]) => {
  const x = args && args.length ? JSON.stringify(args) : ''
  const msg = `ASSERT : ${src} - ${x} - 105`
  const t = new Date().toISOString()
  Log.error(msg)
  if (args) args.unshift(src)
  throw new AppExc(105, 'unexpected_null_object', op || '?', args)
}

export class CacheItem {
  static cacheKey (svc: string, docCl: string, pk: string) : string { 
    return svc + '/' + docCl + '/' + pk
  }

  descriptor: DocClass
  pk: string
  row: Row // En cache globale: détention sous forme row (data décrypté mais sérialisé)
  doc?: $Document // En cache d'une opération: détention d'un Document (pas d'un row)

  constructor (descriptor: DocClass, pk: string, row: Row) {
    this.descriptor = descriptor
    this.pk = pk
    this.row = row
  }

  get cacheKey() { return this.descriptor.fullName + '/' + this.pk}

  get hasDoc () : boolean { return this.doc !== undefined }

  get status () : DocStatus {
    return !this.doc ? DocStatus.NONE : (this.doc._status || DocStatus.NONE)
  }
}

/* 
Chaque opération dispose d'un cache des instances de "Document":
- soit qu'elle veut verrouiller pour mise à jour ou des truction,
- soit qu'elle a créé et qui sera inséré dans la base.
En fin de phase 2, un "commit" de ce cache est lancé afin de mettre
à jour la base de données par les documents créés / mis à jour / supprimés

Le cache est peuplé:
- depuis lecture de la base : oneRow
- depuis un "Document" nouveau : addDoc
- depuis un "dataSer" récupéré d'une liste de sélection
  et compilé en "Document" : addDataSer
Ces méthodes retourn en "Document":
- soit celui qui était déjà en cache (get...),
- soit celui ajouté (add...)

Un cache "global" de "dataSer" réduit le nombre d'accès en base
quand la document y figure (sa version est néanmoins vérifiée par accès à l'index).
*/
export class Cache {

  // Cache locale à l'opération
  op: Operation
  conso?: number[]
  docs: Map<string, CacheItem>

  get db () { 
    AppExc.assert(this.op.db, 'db')
    return this.op.db }

  static MAX_CACHE_SIZE = 1000
  static LAZY_MS = 5000

  // Cache globale
  static globCache: Map<string, Map<string, CacheEntry>> = new Map()
  static srvStatus: SrvStatus | null = null

  static orgCache(op: Operation) : Map<string, CacheEntry> {
    const org = op.org || (op.opName.startsWith('ADMIN') ? 'ADMIN$' :'')
    let oc = Cache.globCache.get(org)
    if (!oc) {
      oc = new Map<string, CacheEntry>()
      Cache.globCache.set(org, oc)
    }
    return oc
  }

  /* Retourne le row déjà en cache ou va le chercher en base et l'inscrit en cache.
  Si le row actuellement en cache est le plus récent on a évité une lecture effective
   (ça s'est limité à un filtre sur index).
  Si le row n'était pas en cache ou que la version lue est plus récente : IL Y EST MIS:
  Certes la transaction peut échouer, mais au pire on a lu une version plus récente.
  - lazy: nombre de SECONDES d'ancienneté accepté pour une lecture non bloquante
  - src: objet NE CONTENANT QUE les propriétés de pk
  */
  static async getRow(op: Operation, docCl: string, src: Object, lazy?: number)
    : Promise<CacheItem | undefined> {
    if (!op.db) return undefined
    let descriptor
    try { descriptor = DocClass.of(op.svc, docCl) } catch(e) {}
    if (!descriptor) return undefined
    const pk = descriptor.pkValue(src)
    const oc: Map<string, CacheEntry> = Cache.orgCache(op)
    const now = Date.now()
    const k = descriptor.fullName + '/' + pk
    let item = oc.get(k) as CacheEntry
    if (item && lazy && ((now - item.time) < (lazy * Cache.LAZY_MS))) {
      item.lru = now
      return new CacheItem(descriptor, pk, cloneRow(item.row))
    }

    if (item) { // trouvé en cache, lecture pour recherche d'un éventuel plus récent
      item.lru = now
      const row = await op.db.oneRow(descriptor.dbName, pk, item.row.v)
      if (row && row.v > item.row.v) { // celui lu est plus récent
        item.row = row
        if (row.deleted) return undefined
      }
      return new CacheItem(descriptor, pk, cloneRow(item.row))
    }

    // Pas trouvé en cache - recherche en base
    const row = await op.db.oneRow(descriptor.dbName, pk, 0)
    if (!row) return undefined // Pas trouvé en base
    // trouvé en base, mis en cache
    item = { lru: now, time: now, row } 
    oc.set(k, item)
    return row.deleted ? undefined : new CacheItem(descriptor, pk, cloneRow(row))
  }

  static updateCache (op: Operation, ci: CacheItem) {
    const oc = Cache.orgCache(op)
    const k = ci.cacheKey
    let item = oc.get(k)
    if (ci.status === DocStatus.DEL) { // suppression
      if (item) {
        item.lru = op.now
        item.row.deleted = true
        item.row.data = encode({ 
          deleted: true, 
          v: op.now, 
          _pk: item.row.pk, 
          _clazz: ci.descriptor.docCl 
        })
      }
    } else {
      if (item) { // remplacement éventuel
        if (ci.row.v > item.row.v) {
          item.row = ci.row
          item.lru = op.now
          item.time = op.now
        }
      } else { // insertion d'un nouveau
        item = { lru: op.now, time: op.now, row: ci.row }
      }
    }
    if (item) oc.set(k, item)
  }

  static _purge (op: Operation) {
    const oc = Cache.orgCache(op)
    if (oc.size > Cache.MAX_CACHE_SIZE) {
      const t: any[] = []
      oc.forEach((value, key) => { t.push({ lru: value.lru, k: key }) } )
      t.sort((a, b) => { return a.lru < b.lru ? -1 : (a.lru > b.lru ? 1 : 0) })
      for (let i = 0; i < Cache.MAX_CACHE_SIZE / 2; i++) {
        const k = t[i].k
        oc.delete(k)
      }
    }
  }

  constructor (operation: Operation) {
    this.op = operation
    this.docs = new Map<string, CacheItem>()
  }

  reinit () {
    this.docs.clear()
  }

  /* Retourne ou lit de la base le Document cité par src:
  - src : objet NE CONTENANT QUE les propriétés de la pk
  Si le document existe déjà compilé dans la cache de l'opération il est retourné.
  Sinon,
  - son row est lu de la cache globale,
  - il est le cas échéant muté
  - il est compilé.
  */
  async getDoc (docCl: string, src?: any, lazy?: number, assert?: string) : Promise<$Document | undefined> {
    let descriptor 
    try {
      descriptor = DocClass.of(this.op.svc, docCl)
    } catch (e) {

    }
    if (!descriptor) {
      if (assert) assertKO(assert, 'getDoc', [this.op.svc, docCl])
      return undefined
    }
    const pk = descriptor.pkValue(src)
    const k = descriptor.fullName + '/' + pk
    let ci = this.docs.get(k)
    if (ci) return ci.doc
    
    ci = await Cache.getRow(this.op, docCl, src, lazy || 0)
    if (!ci) {
      if (assert) assertKO(assert, 'getDoc', [this.op.svc, docCl, pk])
      return undefined
    }
    const { doc, row } = await $Document.rowToDoc(ci.descriptor, ci.row)
    if (!doc) {
      if (!assert) return undefined
      throw assertKO(assert, 'getDoc', [this.op.svc, docCl, k])
    }
    doc._status = DocStatus.NONE
    ci.doc = doc
    ci.row = row
    this.docs.set(k, ci)
    return doc
  }

  /* Met en cache un objet issu de la lecture en mode "report" de la DB.
  CE N'EST PAS un "row".
  Si le document était déjà présent et plus récent, il est CONSERVE.
  Retourne le document (muté et compilé).
  Si newDoc, le status est NEW, sinon c'est NONE (éxistait déjà).
  */
  async putDoc (docCl: string, data: any, newDoc: boolean, assert?: string) 
  : Promise<$Document | undefined> {
    let pk: string = '?'
    try {
      const doc = await $Document.newDocument(this.op.svc, docCl, data) as $Document
      const descriptor = doc.descriptor
      if (!doc) {
        if (!assert) return undefined
        throw assertKO(assert, 'putDoc', [this.op.svc, docCl, pk])
      }

      pk = descriptor.pkValue(data)
      const k = descriptor.fullName + '/' + pk
      let ci = this.docs.get(k)
      if (ci && ci.doc && ci.doc.v >= doc.v) return ci.doc

      doc._status = newDoc ? DocStatus.NEW : DocStatus.NONE
      const row = doc.toRow()
      if (!ci) {
        ci = new CacheItem(descriptor, pk, row)
        this.docs.set(k, ci)
      }
      ci.row = row
      ci.doc = doc
      return doc
    } catch (e) { 
      if (!assert) return undefined
      assertKO(assert, 'putDoc', [this.op.svc, docCl, pk])
    }
  }

  /* Marque le document identifié par sa pk 
  IL DOIT avoir été lu auparavent !
  - si c'est un document synchronisable, le mettra à jour en "zombi"
  - sinon l'inscrit pour suppression effective.
  - si le document a status NEW, il est retiré (ne sera pas créé).
  - sinon son status est à DEL.
  */
  delDoc (docCl: string, pk: string) {
    const k = this.op.svc + '/' + docCl + '/' + pk
    let ci = this.docs.get(k)
    if (ci) {
      if (ci.status === DocStatus.NEW) this.docs.delete(k)
      // @ts-expect-error
      else ci.doc._status = DocStatus.DEL
    }
  }

  /* Prépare les écritures en base depuis la liste des documents ayant changé
  - constitue la liste op.updates pour notification aux sessions abonnées.
  */
  commit () {
    AppExc.assert(this.db, 'db')
    const updates: CacheItem[] = []
    // @ts-expect-error
    const db: DBabstract = this.op.db
    this.op.impactedSubs = new ImpactedSubs()
    for (const [k, ci] of this.docs) {
      if (ci.status === DocStatus.NONE) continue
      const d: DocClass = ci.descriptor
      // @ts-expect-error
      const doc: $Document = ci.doc
      ci.row = doc._status === DocStatus.UPD || doc._status === DocStatus.NEW ?
        doc.toRow(this.op.now) : doc.toZombiRow(this.op.now)
      updates.push(ci)
      if (doc._status === DocStatus.UPD)
        db.writeRow(updType.UPDATE, d.dbName, ci.row)
      else if (doc._status === DocStatus.NEW)
        db.writeRow(updType.CREATE, d.dbName, ci.row)
      else { // DocStatus.DEL
        if (d.sync) db.writeRow(updType.UPDATE, d.dbName, ci.row)
        else db.deleteRow(d.dbName, ci.pk)
      }
      if (d.sync && d.colls) {
        const is = this.op.impactedSubs.getEntry(d.docCl, ci.pk)
        if (ci.row && d.colls) 
          this.manageColls(db, doc, ci.row, d, is)
      }
    }
    this.op.setUpdates(updates)
  }

  /* Traitement des collections créées / modifiées / supprimées:
    - inscription dans impactedSubs
    - création des rowQ : trace des disparitions des collections "mutables"
  */
  manageColls (db: DBabstract, doc: $Document, row: Row, d: DocClass, is: ImpactedSub) {

    if (d.colls) for (const [n, collection] of d.colls) {
    
      // b, a : valeurs de la propriété clé de la collection n AVANT / APRES mise à jour éventuelle

      // Si null, la propriété n'avait pas de valeur AVANT
      const b = doc._before ? doc._before.get(n) : null
      if (b) is.setColl(n, b)

      // Si null, la propriété n'a pas de valeur APRES
      const a = doc._status !== DocStatus.DEL ? doc.collValue(n) : null
      if (a) is.setColl(n, a)
      
      if (!collection.mutable) continue
      if (doc._status === DocStatus.NEW) continue

      // Inscription dans les rowQ : seulement pour les mutables ayant changé (pouvant avoir quitté)
      // Ceux qui n'étaient pas AVANT n'ont pas à être inscrit en rowQ
      if (!b) continue

      if (doc._status === DocStatus.DEL) { 
        // le ou les termes "before" quittent le ou les (list) documents
        if (collection.list) for (const x of b) db.writeRowQ(d.dbName, n, row.pk, row.v, x)
        else db.writeRowQ(d.dbName, n, row.pk, row.v, b[0] || '')
        continue
      }

      // Il y avait une valeur AVANT (b existe): diffère-t-elle de celle APRES ?
      // Tous les termes "before" qui y étaient AVANT 
      // et ne le sont plus MAINTENANT quittent le document
      if (collection.list) {
        const as = a ? new Set(a) : new Set()
        for (const x of b) 
          if (!as.has(x)) db.writeRowQ(d.dbName, n, row.pk, row.v, x)
      } else if (a && (a[0] !== b[0])) 
        db.writeRowQ(d.dbName, n, row.pk, row.v, b[0] || '')
    }
  }
} 
