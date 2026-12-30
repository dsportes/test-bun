import { Crypt } from './crypt'
import { AppExc, type CodeLabel } from './base'
import config from '../config'

const maxHist = config.historyduration

/*
Le `TYPE` est codifié sur une lettre et 0, 1 ou 2 lettres d'option `H` et `D`.
- `I F S` : Index de propriété ayant une valeur supportant les comparaisons d'égalité ou d'ordre (LT LE EQ GE GT). Utilisation dans les _report_.
  - `I`: integer, `F`: float, `S`: string

- `K et KH` : clé (_scalaire_). 
  - `K` : les valeurs sont des _string_ du jeu de caractères base64-URL `a-z A-Z 0-9 - _`.
    - Pour une propriété `a` de valeur `va` la valeur indexée est `va`.
    - Pour un tuple `a_b` de valeurs `va` et `vb` la valeur indexée est `va/vb`.
  - `KH` : les valeurs sont des strings sans limitation, l'index _hache_ les valeurs, la _vraie_ valeur en index de DB est _opaque_.
    - Pour une propriété `a` de valeur `va` la valeur indexée est `hash(va)`.
    - Pour un tuple `a_b` de valeurs `va` et `vb` la valeur indexée est `hash(va)/hash(vb)`.
  - l'opérateur `eq` d'égalité est possible avec une opérande _scalaire_:
    - `'a' eq 'x1'`
    - `'a_b' eq 'x1'`
  - l'opérateur `contains_any` est possible avec un opérande _set_:
    - `'a' contains_any([x1, x2, ...])` 
    - `'a_b' contains_any([x1, x2, ...])` 
    - retournent _true_ si LA valeur de `a` ou `a_b` est égale à `x1` ou à `x2` ou ...

- `L et LH` : liste de clés (tuple interdit), ordonnée et sans doublon.
  - `L` : les valeurs sont des _string_ du jeu de caractères base64-URL `a-z A-Z 0-9 - _`.
    - Pour une propriété `a` de valeur `[a1, a2, ... an]` la valeur indexée est `a1,a2,...,an`. La virgule est une terminaison PAS un séparateur.
    - seul l'opérateur `contains_any` est possible:
      - `'a' contains_any([x1, x2, ...])` 
      - retourne _true_ si une des valeurs de `a` est égale à `x1` ou à `x2` ou ...
  - `LH` : les valeurs sont des strings sans limitation, l'index _hache_ les valeurs, la _vraie_ valeur en index de DB est _opaque_.
    - Pour une propriété `a` de valeur `[a1, a2, ... an]` la valeur indexée est `hash(a1),hash(a2),...,hash(an)`.
    - seul l'opérateur `contains_any` est possible:
      - `'a' contains_any([x1, x2, ...])` 
      - retourne _true_ si une des valeurs _hachée_ de `a` est égale à une des valeurs _hachées_ `x1` ou à `x2` ou ...

- Option `D` _index daté_ pour les types `K` et `L`: `KD KHD LD LHD`
  - quand la propriété / tuple est MODIFIABLE ET que le document est _synchronisable_, l'index est une **séquence datée de valeurs**: `271@x1;272@x2;....`
  - pour `KHD LHD`, les _hash_ des valeurs sont considérées, pas les valeurs elle-mêmes.
  - `271` : instant (d'après la date_heure de l'opération) le plus récent où cette valeur a été affectée.
  - A chaque mise à jour la séquence est réduite aux seules valeurs rencontrées au cours des 2 dernières années afin d'éviter des historiques à rallonge.
  - l'index permet de savoir si une valeur `x1` **a été un jour (récent)** une valeur de cette propriété / tuple: pour savoir si elle l'est encore ou non il faut lire la vraie valeur de la propriété / tuple dans le document.
  - `KD KHD`: la propriété 'a' ou le tuple 'a_b' a une valeur élémentaire.
    - l'opérateur `eq` d'égalité est possible avec un opérande _scalaire_:
      - `'a' eq 'x1'` retourne _true_ si la valeur _actuelle_ (la plus récente) est `x1`.
      - `'a_b' eq 'x1'` retourne _true_ si la valeur _actuelle_ (la plus récente) est `x1`.
    - l'opérateur `contains_any` est possible avec un opérande _set_:
      - `'a' contains_any([x1, x2, ...])` 
      - `'a_b' contains_any([x1, x2, ...])` 
      - retournent _true_ si LA valeur de `a` ou `a_b` a été _un jour récent_ été égale à `x1` ou à `x2` ou ...
  - `SD SHD`: la propriété 'a' est un set de valeurs: `a1,a2,...,an,`
    - seul l'opérateur `contains_any` est possible:
      - `'a' contains_any([x1, x2, ...])` 
      - retourne _true_ si une des valeurs de `a` a été _un jour récent_ été égale à `x1` ou à `x2` ou ...

L'analyse du TYPE d'un index aboutit à un certain nombre de _flags_:
- `majorType`: 'K L I F S'
- `isPk`: boolean
- `isList`: boolean
- `isHash`: boolean
- `isDated`: boolean
*/
export enum PropType { I, F, S, K, L, KH, LH, KD, LD, KHD, LHD }
const majorTypes = [PropType.I, PropType.F,  PropType.S, PropType.K, PropType.L, 
    PropType.K, PropType.L, PropType.K, PropType.L, PropType.K, PropType.L]

export type Idx = {
  name: string
  pt: PropType
  tuple: string[]
  majorType: PropType
  isPk: boolean
  isList: boolean
  isHash: boolean
  isDated: boolean
  isTuple: boolean
}

const services: Set<string> = new Set()
export const declareSvc = (svc: string) : string => { 
  services.add(AppExc.assert(Syntax.svc(svc), 3, 'svc_syntax', [svc])) 
  return svc
}

export class Syntax {
  static readonly regvar = /^[a-z][a-zA-Z0-9]*$/
  static var = (n: string) : string => { return this.regvar.test(n) ? n : '' }

  static readonly regenum = /^[a-z][a-zA-Z0-9]*$/
  static enum = (n: string) : string => { return this.regenum.test(n) ? n : '' }

  static readonly regdoc = /^[A-Z$][a-zA-Z0-9]*$/
  static doc = (n: string) : string  => { return this.regdoc.test(n) ? n : ''}

  static readonly regsvc = /^[A-Z][a-zA-Z0-9]*$/
  static svc = (n: string) : string => { return this.regsvc.test(n) ? n : ''}

  static readonly regprop = /^[a-zA-Z][a-zA-Z0-9]*$/
  static prop = (n: string) : string => { return this.regprop.test(n) ? n : ''}

  static readonly regb64 = /^[a-zA-Z0-9-_]*$/
  static b64 = (n: string) : string => { return this.regprop.test(n) ? n : ''}
}

export class EnumClass {
  private static enumClasses: Map<string, EnumClass> = new Map()
  /* Retourne le descriptif de la classe d'énumération svc/name - AppExc si non trouvé */
  static of (svc: string, name: string) : EnumClass {
    return AppExc.assert(this.enumClasses.get(svc + '/' + name), 3, 'unknown_enum_class', [svc + '/' + name])
  }
  static get size () { return this.enumClasses.size }

  readonly svc: string
  readonly name: string
  readonly enumCred: string | undefined
  readonly enumValues: CodeLabel[] | undefined

  /* Déclaration d'une classe d'énumération
    - svc: service
    - name: nom /^[a-z][a-zA-Z0-9]*$/
    - enumCred: SI énumération extérieure, nom du Credential qui en contrôle la liste de valeurs.
    - enumValues: SINON liste explicite des couples [code, label]
  */
  constructor (svc: string, name: string, enumCred?: string,  enumValues?: CodeLabel[] ){
    this.svc = AppExc.assert(Syntax.svc(svc), 3, 'svc_syntax', svc)
    this.name = Syntax.enum(name)
    if (enumCred) this.enumCred = Syntax.doc(enumCred)
    else this.enumValues = enumValues
    EnumClass.enumClasses.set(svc + '/' + name, this)
  }

}

type hitem = {
  v: number
  s: Set<string>
}

export class DocClass {
  private static docClasses: Map<string, DocClass> = new Map()
  static get size () { return this.docClasses.size }

  static all () : DocClass[] { return Array.from(this.docClasses.values())}

  /* Retourne le descriptif de la classe de document svc/docCl - AppExc si non trouvé */
  static of (svc: string, docCl: string) : DocClass {
    return AppExc.assert(this.docClasses.get(svc + '/' + docCl), 3, 'unknown_doc_class', svc + '/' + docCl)
  }

  get fullName () : string { return this.svc + '/' + this.docCl }
  get dbName () : string { return (this.svc + '$' + this.docCl).toUpperCase() }

  /* Retourne la classe (Function) associée à la propriété prop
  ou la classe racine du document.
  */
  subClass (prop?: string) : Function | undefined {
    return prop ? this.subClasses.get(prop) : this.defaultClass
  }

  readonly svc: string
  readonly docCl: string
  subClBy: string = ''
  isSync: boolean = true
  embedCredName: string = ''
  readonly pk!: Idx
  private indexes: Map<string, Idx> = new Map()
  private subClasses: Map<string, Function> = new Map()
  private defaultClass: Function | undefined = undefined
  get defClass () { return this.defaultClass }

  allIdx () { return this.indexes.values() }

  pkValue (src: any) { return this.idxValue(this.pk, src) }

  /* Retourne le descriptif de l'index 'p1_p2' - AppExc si non trouvé */
  idxOf (name: string) : Idx {
    return AppExc.assert(this.indexes.get(name), 3, 'unknown_docclass_prop', this.fullName + '.' + name)
  }

  /* Déclaration d'une classe de document
    - `svc`: code du service
    - `docCl`: nom de la classe du document.
    - `subClBy`: il existe une sous-classe d'implementation selon la valeur de cette propriété
    - `sync`: true si le document est _synchronisable_. Remarques: 
      - un document peut être _sync_ et n'avoir aucun index daté.
      - si un document a au moins UN index daté, il doit être _sync_.
    - `indexes: { p1_p2: PropType, p3: ProptType ... }`
      - une entrée par _index_ donne, le nom de la propriété `p1` ou le tuple `p1_p2`.
      - le premier index cité est la _clé primaire_, type `K ou KH`.
  */
  constructor (svc: string, docCl: string, indexes: any) {
    AppExc.assert(services.has(svc), 3, 'unknown_svc', svc)
    this.svc = svc
    this.docCl = Syntax.doc(docCl)
    AppExc.assert(!DocClass.docClasses.has(this.fullName), 3, 'duplicate_docclass', this.fullName)

    for(const name in indexes) {
      AppExc.assert(!this.indexes.has(name), 3, 'duplicate_docclass_prop', this.fullName + '.' + name)
      const pt: PropType = indexes[name]
      // @ts-expect-error
      const majorType: PropType = majorTypes[pt]
      if (this.indexes.size === 0)
        AppExc.assert(pt === PropType.K || pt === PropType.KH, 3, 'docclass_prop_pk_type', this.fullName + '.' + name)
      const tuple = name.split('_')
      for (const x of tuple) AppExc.assert(Syntax.prop(x), 3, 'docclass_prop_syntax', this.fullName + '.' + x)
      if (tuple.length !== 1) AppExc.assert(majorType === PropType.K, 3, 'tuple_forbidden', this.fullName + '.' + name)  
      const idx =  { name, pt, tuple, majorType,
        isPk: this.indexes.size === 0,
        isList: majorType === PropType.L,
        isHash: pt === PropType.KH || pt === PropType.KHD || pt === PropType.LH || pt === PropType.LHD,
        isTuple: tuple.length !== 1,
        isDated: pt === PropType.KHD || pt === PropType.LHD
      }
      this.indexes.set(name, idx)
      if (tuple.length === 1) this.pk = idx
    }    
    DocClass.docClasses.set(this.fullName, this)
  }

  subClassBy (prop: string) : DocClass {
    this.subClBy = prop ? Syntax.prop(prop) : ''
    return this
  }

  embedCred (credName: string) : DocClass {
    this.embedCredName = credName
    return this
  }

  nosync () : DocClass {
    this.isSync = false
    return this
  }

  // Par Registry pour register de la classe d'implémentation du document
  // Pour une sub-class, value valeur de la propriété subClBy
  setClass (clazz: Function, value? : string) {
    if (value) {
      AppExc.assert(Syntax.b64(value), 3, 'doc_subclass_prop_value', this.fullName + '.' + value)
      AppExc.assert(this.subClBy, 3, 'doc_subclass_nosubcl', this.fullName + '.' + value)
      this.subClasses.set(value, clazz)
    }
    else this.defaultClass = clazz
  }

  /* Retourne la valeur indexable de la propriété 'idx' dans l'objet obj seon son TYPE
    Retourne des valeurs par défaut si obj[name] n'existe pas
      - 0 pour INT, 0.0 pour FLOAT, '' pour string
    Pour PKEY KEY HKEY retourne : 
      - pour un tuple p1_p2: "h1,h2," où h1 et h2 sont les shaS des valeurs de p1 et p2 ('' si absentes)
      - pour une propriété p1: "v1" où v1 est la valeur de p1, OU shaS(v1) si p1 est "nohash"
    Pour SET HSET retourne : "h0,h1,...," où h1, h2 ... sont les shaS des valeurs de p1 (est un Array). 
  */
  idxValue (idx: Idx, obj: any ) : any {
    const name = idx.name
    switch (idx.pt) {
      case PropType.I : return obj[name] || 0
      case PropType.F : return obj[name] || 0.0
      case PropType.S : return obj[name] || ''
    }
    if (idx.isList) {
      // List : 'a1,a2,...an,' OU 'ha1,ha2,...,han,' OU ''
      const v = obj[name]
      if (!v || (!Array.isArray(v))) return ''
      const vals: string[] = []
      for (const vx of v)
        vals.push(idx.isHash ? (vx ? Crypt.shaS(vx) : '') : (vx ? vx : ''))
      return (vals.length ? vals.sort().join(',') : (vals.length === 1 ? vals[0] : '')) + ','
    }
    // Tuple : 'a1' OU 'ha1' OU 'a1/b1' OU 'ha1/hb1'
    const vals: string[] = new Array(idx.tuple.length)
    for (let i = 0; i < idx.tuple.length; i++) {
      // @ts-expect-error
      const v = obj[idx.tuple[i]] || ''
      vals[i] = idx.isHash ? Crypt.shaS(v) : v
    }
    return vals.join('/')
  }

  /* Construit et normalise un historique de valeurs :
    - before: historique avant du set: t2:v1,v2, t1:v3 t0:v4,v5,
    - value: valeur actuelle du set: v9,v8,v1
    - v : version: t3
  Retourne le nouvel historique: t3:v9,v8,v1, t2:v2, t1:v3, (t0 trop vieux disparaît de l'historique)
  - les valeurs v sont 'a1/a2' pour un tuple
  - historique: t2:v1,v2, t1:v3 t0:v4,v5,
    - A t2 (valeur la plus récente), la propriété avait pour valeur : v1 v2
    - A t1 (antérieurement à t2), la propriété avait la valeur v3 (et peut-être v1 et / ou v2)
    - A t0 (antérieurement à t), la propriété avait les valeurs v4 et V5 (et peut-être v1 v2 v3)
      toutes celles citées avant. Une valeur apparaît sous l'instant ti qui l'a eu en dernier.
  */
  static rebuiltHist (before: string, value: string, v: number) : string {
    const bef = before ? before.split(' ') : []
    if (bef.length === 0) return v + ':' + value
    const an = value.split(',')
    const sn: Set<string> = new Set()
    for (const x of an) if (x) sn.add(x)
    const hist: [hitem] = [{v, s: sn}]
    for (let i = 0; i < bef.length; i++) {
      const s = bef[i]
      // @ts-expect-error
      const j = s.indexOf(':'); const t = parseInt(s.substring(0,j)); const a = s.substring(j + 1).split(',')
      if (v - t > maxHist) {
        if (i === 0) return  v + ':' + value
        break
      }
      const si: Set<string> = new Set()
      for (const x of a) if (x && !sn.has(x)) si.add(x)
      if (si.size) hist.push({ v: t, s: si})
    }
    const res = []
    for(const h of hist) {
      const a = Array.from(h.s).sort().join(',')
      res.push(h.v + ':' + a + ',')
    }
    return res.join(' ')
  }

}

// A: redac@toto  B: credaut$1  C: redac{Auteur$0.section}
export enum DefCredType { A, B, C}

class DefCred {
  type: DefCredType 
  cred: string // nom du credential : redac
  idc: string = '' // type A, ID explicite du credential
  iarg: number = 0 // type B ou C : index de l'argument donnant la valeur
  docCl?: DocClass // type C : classe de document
  idx?: Idx // type C : tuple donnant la valeur

  constructor (type: DefCredType, cred: string) {
    this.type = type
    this.cred = cred
  }
}

/* 
new Def('AS2', 'Publication', 'autid', 'sujets')
  .credA(0, 'redac', '1')
  .credB(0, 'credaut', 0)
  .credC(0, 'redac', 'Auteur', 0, 'section')

Pour chaque credential:
.credA(0, 'redac', '1') --> `redac@1` (premier du groupe 0)
.credB(0, 'credaut', 0) --> `credaut@$0` (second du groupe 0)
.credC(1, 'redac', 'Auteur', 0, 'section') --> `redac@{Auteur@$0.section}` (premier du groupe 1)

credA(igr: number, credname: string, idc: string)
credB(igr: number, credname: string, iarg: string) 
credC(igr: number, credname: string, docCl: string, iarg: string, prop: string)
- igr: indice du groupe
- credname: nom du credential

  - credA : 
    - idc: ID explicite du credential

  - credB :
    - iarg: indice de l'argument donnant l'ID du credential

  - credC :
    - docCl :classe du document de référence ...
    - iarg: dont la pk est donnée par l'argument iarg ...
    - tuple: dont la propriété / tuple 'tuple' donne la valeur de l'ID du credential
*/
export class DefClass {
  private static defClasses : Map<string, DefClass> = new Map()
  static get size () { return this.defClasses.size }

  static of (svc: string, name: string) : DefClass { 
    return AppExc.assert(this.defClasses.get(svc + '/' + name), 3, 'defclass_not_found', svc + '/' + name)
  }

  docClass: DocClass
  tupleP: Idx | undefined
  tupleS: Idx | undefined
  creds: [DefCred[], DefCred[]] = [[], []]
  name: string = '' // Par exemple 'Publication/auteur/sujets'

  get nbArgs () { return !this.tupleP ? 0 : (!this.tupleS ? 1 : 2) }

  constructor (svc: string, docCl: string, tupleP?: string, tupleS?: string) {
    this.docClass = DocClass.of(svc, docCl)
    this.name = this.docClass.docCl
    if (tupleP) {
      this.tupleP = this.docClass.idxOf(tupleP)
      // une sélection ne peut porter que sur des index K ou L
      AppExc.assert(this.tupleP.majorType >= PropType.K, 3, 'defclass_sel_p_type', this.docClass.fullName + '.' + this.tupleP?.name)
      this.name += '/' + tupleP
      if (tupleS) {
        // aucune sélection secondaire après une sélection sur pk
        AppExc.assert(!this.tupleP.isPk, 3, 'defclass_sel_s_afterpk', this.docClass.fullName + '.' + this.tupleP?.name)
        this.tupleS = this.docClass.idxOf(tupleS)
        // une sélection sur pk doit être primaire, pas secondaire
        AppExc.assert(!this.tupleS.isPk, 3, 'defclass_sel_s_ispk', this.docClass.fullName + '.' + this.tupleS?.name)
        // une sélection ne peut porter que sur des index K ou L
        AppExc.assert(this.tupleS.majorType >= PropType.K, 3, 'defclass_sel_s_type', this.docClass.fullName + '.' + this.tupleS?.name)
      }
      this.name += '/' + tupleS
    }
    DefClass.defClasses.set(this.docClass.svc + '/' + this.name, this)
  }

  private credx (igrp: number, credName: string) {
    AppExc.assert(igrp >= 0 && igrp <= 1, 3, 'defclass_cred_igrp1', this.docClass.fullName + '[' + igrp + ']')
    AppExc.assert((this.tupleP && igrp === 0) || (this.tupleS && igrp === 1), 3, 'defclass_cred_igrp2', this.docClass.fullName + '[' + igrp + ']')
    // TODO check credName
  }

  credA (igrp: number, credName: string, idc: string) : DefClass {
    this.credx(igrp, credName) 
    const dc = new DefCred(DefCredType.A, credName)
    dc.idc = idc
    this.creds[igrp]?.push(dc)
    return this
  }

  credB (igrp: number, credName: string, iarg: number) : DefClass {
    this.credx(igrp, credName) 
    const dc = new DefCred(DefCredType.B, credName)
    AppExc.assert(iarg >= 0 && iarg < this.nbArgs, 3, 'defclass_credb_iarg', this.docClass.fullName + '[' + igrp + ']')
    dc.iarg = iarg
    this.creds[igrp]?.push(dc)
    return this
  }

  credC (igrp: number, credName: string, docCl: string, iarg: number, tuple: string) : DefClass {
    this.credx(igrp, credName) 
    const dc = new DefCred(DefCredType.B, credName)
    AppExc.assert(iarg >= 0 && iarg < this.nbArgs, 3, 'defclass_credc_iarg', this.docClass.fullName + '[' + igrp + ']')
    dc.iarg = iarg
    dc.docCl = DocClass.of(this.docClass.svc, docCl)
    dc.idx = dc.docCl.idxOf(tuple)
    this.creds[igrp]?.push(dc)
    return this
  }

}

export function stats () : string {
  return `${EnumClass.size} EnumClasses; ${DocClass.size} DocClasses; ${DefClass.size} DefClasses;`
}