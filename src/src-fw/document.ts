import { encode, decode } from '@msgpack/msgpack'

import type { Row } from './base'
import { DocClass, PropType } from './schema'
import { Registry, $ADocument } from './registry'
// import { $CredTempl } from './documents'

export enum DocStatus { NONE, UPD, NEW, DEL }

export class $Document extends $ADocument {
  // get _classInfo _descriptor _svc _docCl _subCl
  _org: string = ''
  _status?: DocStatus
  _before?: Map<string, string[]> // Map des valeurs des collections AVANT
  _deleted?: boolean
  /* Pour chaque propriété / tuple p de type HKEY ou HSET,
  _hist[p] est la valeur historisée de p */
  _hist?:any

  v: number = 0
  release: number = 0 // numéro de release de la structure de l'objet
  maxLife?: number // EPOCH en MINUTES de fin de vie logique du document
  embedCreds?: any
  
  /* Mute un data en fonction de sa release et d'éventuelles options
  Met à jour, supprime ajoute les propriétés requises dans la
  dernière version en fonction de sa release actuell.
  Retourne le nouveau data muté.
  RETOURNE undefined SI AUCUNE MUTATION N'A ETE NECESSAIRE
  et de l'indicateur de mutation (false si inchangé)
  */
  static async mutate (data: any) : Promise<any> {
    return undefined
  }

  // Numéro de release de la structure de la classe
  get classRelease() : number {
    return (this.constructor as any)['release']
  }

  // true si le Document est de la dernière release
  get hasLastRelease () : boolean {
    return this.release === this.classRelease
  }

  // Retourne la VALEUR de la pk calculée depuis le document
  get myPk () : string { 
    return this.descriptor.pkValue(this)
  }

  // Retourne la VALEUR NON HACHEE de pk (séparation par /)
  // get myPkNH () : string { return this.descriptor.pkValue(this, true)}

  // Retourne true si le document n'est pas _zombi_ et n'a pas dépassé sa maxLife
  isAlive (now: number) : boolean {
    if (this._deleted) return false
    return !this.maxLife || (this.maxLife * 60000 > now)
  }

  get isZombi () : boolean {
    return this._deleted || this._status === DocStatus.DEL
  }

  /* Retourne la VALEUR de la propriété "collection" nommée name:
  C'est un STRING[] des valeurs hachées.
  Quand la propriété de collection N'EST PAS une liste, sa valeur est [0]
  collValue (name: string) : string[] { return this.descriptor.getCollId(this, name)}
  */

  /* Retourne la VALEUR la propriété / tuple d'index nommée name */
  idxValue (name: string) : any { 
    return this.descriptor.idxValue(this.descriptor.idxOf(name), this)}

  /* Invoqué après lecture de DB, désérialisation du data et création
  du Document associé. Traitement éventuel, pour génération de propriétés
  d'aide / techniques faciltant les consultations / mises à jour applicatives.
  FACULTATIF: compile () { }
  */

  /* Invoqué pour sérialisation un Document à destination de l'application terminale.
  Passe dans le "résultat" de l'opération.
  A défaut de surcharge applicative:
  - transmet org et clazz et 
  - toutes les propriétés du document dont le nom ne commencent pas par _
  */
  serialForApp (clazz: string) : Uint8Array { 
    const d: any = { clazz }
    // @ts-expect-error
    for (const k of Object.keys(this)) if (k.charAt[0] !== '_') d[k] = this[k]
    return encode(d)
  }

  // Surchargé par classe
  async compile () {}

  /* Méthodes INTERNES au FW ***************************************************/

  /*
  embedCred (credTemplates: Object) {
    if (!this.embedCreds) this.embedCreds = {}
    if (credTemplates) 
      for(let credId in credTemplates) {
        const c = new $CredTempl((credTemplates as any)[credId])
        if (this.descriptor.docCl === c.docCl && this.myPk === c.docPk)
          (this.embedCreds as any)[credId] = c.toEmbedCred()
      }
  }
  */

  /* Construit un $Document et son row depuis un row.
    - son _status est DocStatus.NEW
    - le row d'entrée a si nécessaire été muté dans la dernière release
    - le document est compilé
  */
  static async rowToDoc (descriptor: DocClass, _row: Row)
    : Promise<{ doc: $Document | undefined, row: Row }> {
    let row = _row
    let doc: $Document | undefined = undefined
    if (row.data)
      try {
        const m = (descriptor.defClass as any)['mutate']
        let data = decode(row.data)
        const mutated = await m(data)
        doc = await $Document.newDocument(descriptor.svc, descriptor.docCl, mutated || data)
        if (doc) {
          if (_row._org) doc._org = _row._org 
          if (mutated) row = doc.toRow()
        }
      } catch (e) { }
    return { doc, row }
  }

  /* Construit un document depuis un objet de propriétés
  obtenu depuis la DB:
  - soit par getDoc de Cache,
  - soit par un report.
  */
  static async newDocument (svc: string, docCl: string, data: any) 
  : Promise<$Document | undefined> {
    try {
      const doc = Registry.newD(svc, docCl, data) as $Document
      if (!doc.release)
        doc.release = (doc.constructor as any)['release'] || 0
      doc.v = data.v || 0
      for (const [key, value] of Object.entries(data)) 
        if (!key.startsWith('_')) (doc as any)[key] = value
      if (data._hist) {
        doc._hist = {}
        for (const [key, value] of Object.entries(doc._hist))  
          doc._hist[key] = value
      }
      await doc.compile()
      return doc
    } catch (e) {
      return undefined
    }
  }

  /*
  setBefore () {
    this._before = this.descriptor.extractColls(this)
  }
  */

  /* Construit un "row" pour DB depuis un document - data encodé pas crypté */
  toRow (now?: number) {
    const d: any = {}
    // @ts-expect-error
    for (const k of Object.keys(this)) if (k.charAt(0) !== '_') d[k] = this[k]
    const v = now || d['v']
    d['v'] = v
    // @ts-expect-error
    const row: row = { v, pk: this.myPk }
    const ml = this['maxLife']; if (ml) row.maxLife = ml
    const dt = this.descriptor
    for(const idx of dt.allIdx()) {
      let indexVal = dt.idxValue(idx, this)
      if (idx.majorType === PropType.K || idx.majorType === PropType.L) {
        /* Création / mise à jour de l'historique de la propriété
          La valeur de l'index est l'historique mis à jour de la propriété
          et non la valeur de la propriété */
        if (!d._hist) d._hist = {}
        const bef: string = this._hist && this._hist[idx.name] ? this._hist[idx.name] : ''
        indexVal = DocClass.rebuiltHist(bef, indexVal, v)
        d._hist[idx.name] = indexVal
      }
      (row as any)[idx.name] = indexVal
    }
    row.data = encode(d)
    return row
  }

  /* Construit un "row minimal" pour DB - data null */
  toZombiRow (now: number) : Row {
    return { deleted: true, v: now, pk: this.myPk, data: null }
  }

}
