import { Crypt } from './crypt'
import { AppExc, type CodeLabel } from './base'
import config from '../config'

const maxHist = config.historyduration

/*
Les `TYPE` sont: `KEY PKEY HKEY SET HSET INT FLOAT STRING`
- `PKEY KEY SET` : Index de propriété / tuple **IMMUABLE** de _key_ élémentaire ou _set_
  - `p1_: KEY` : valeur de l'index hash(v1)
  - `p1: KEY` : valeur de l'index v1 (sans hash) v1 ayant une syntaxe base64-URL.
  - `p1_p2: KEY` : valeur de l'index hash(v1 / v2)
  - `PKEY KEY`: valeur élémentaire
    - la comparaison est par égalité stricte: `p1 = x1`.
  - `SET`: set de valeurs: h1;h2;h3 ....
    - la comparaison `p1 contains_any(x1, x2, ...)` retourne _true_ si une des valeurs du set `p1` est égale à l'une des valeurs x1 ou x2 ou ... 

- `HKEY HSET` : Index **historisé** de propriété / tuple MUTABLE de _key_ élémentaire ou _set_.
  - la valeur de l'index est le set de l'historique daté des valeurs : `271@h1;272@h2;....`
    - `271` : 3 chiffres AAT l'année / trimestre le plus récent où cette valeur a été affectée. A chaque mise à jour cet historique est réduit aux seules valeurs rencontrées au cours des 2 dernières années ce qui évite des historiques à rallonge.
    - l'index permet de savoir si une valeur x1 **a été un jour (récent)** une valeur de cette propriété / tuple: pour savoir si elle l'est encore ou non il faut lire la vraie valeur de la propriété / tuple dans le document.
  - `HKEY`: p1 a une valeur élémentaire
    - la comparaison `p1 contains_any(x1, x2, ...)` retourne _true_ si LA valeur de `p1` a, un jour, été égale à x1 ou à x2 ou ...
  - `HSET`: set de valeurs: `h1;h2;h3`
    - TOUTES les valeurs `h1 h2 ...` sont ajoutées à l'historique.
    - la comparaison `p1 contains_any(x1, x2, ...)` retourne _true_ si une des valeurs du set des valeurs de `p1` a, un jour (récent), été x1 ou x2 ou ... 
   
- `INT FLOAT STRING` : Index de propriété ayant une valeur supportant les comparaisons d'égalité ou d'ordre (LT LE EQ GE GT). Utilisation dans les _report_.
*/
export enum propType { PKEY, KEY, HKEY, SET, HSET, INT, FLOAT, STRING }

export type Idx = {
  name: string
  pt: propType
  tuple: string[]
  nohash: boolean
}

const assert = (x: any, code: string, label: string) : any => {
  if (!x) throw new AppExc(3, code, '', [label])
  return x
}

const services: Set<string> = new Set()
export const declareSvc = (svc: string) => { services.add(assert(Syntax.svc(svc), 'svcsyntax', svc)) }
export const assertSvc = (svc: string) : string => { 
  if (!services.has(svc)) throw new AppExc(3, 'unknownsvc', '', [svc])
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
}

export class EnumClass {
  private static enumClasses: Map<string, EnumClass> = new Map()
  /* Retourne le descriptif de la classe d'énumération svc/name - AppExc si non trouvé */
  static of (svc: string, name: string) : EnumClass {
    return assert(this.enumClasses.get(svc + '/' + name), 'unknownenumclass', svc + '/' + name)
  }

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
    this.svc = assertSvc(Syntax.svc(svc))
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

  static all () : DocClass[] { return Array.from(this.docClasses.values())}

  /* Retourne le descriptif de la classe de document svc/docCl - AppExc si non trouvé */
  static of (svc: string, docCl: string) : DocClass {
    return assert(this.docClasses.get(svc + '/' + docCl), 'unknowndocclass', svc + '/' + docCl)
  }

  get fullName () : string { return this.svc + '/' + this.docCl }
  get dbName () : string { return (this.svc + '$' + this.docCl).toUpperCase() }

  /* Retourne la classe (Function) associée à la propriété prop
  ou la classe racine du document.
  */
  subClass (prop?: string) : Function | undefined {
    return prop ? this.subClasses.get(prop) : this.defaultClass
  }

  setClass (clazz: Function, prop? : string) {
    if (prop) this.subClasses.set(assert(Syntax.prop(prop), 'docclasspropsyntax', this.fullName + '.' + prop), clazz)
    else this.defaultClass = clazz
  }

  readonly svc: string
  readonly docCl: string
  readonly subClBy: string
  readonly sync: boolean
  readonly pk!: Idx
  private indexes: Map<string, Idx> = new Map()
  private subClasses: Map<string, Function> = new Map()
  private defaultClass: Function | undefined = undefined
  get defClass () { return this.defaultClass }

  allIdx () { return this.indexes.values() }

  pkValue (src: any) { return this.idxValue(this.pk, src) }

  /* Retourne le descriptif de l'index 'p1_p2' - AppExc si non trouvé */
  idxOf (name: string) : Idx {
    return assert(this.indexes.get(name), 'unknowndocclassprop', this.fullName + '.' + name)
  }

  /* Déclaration d'une classe de document
    - `svc`: code du service
    - `docCl`: nom de la classe du document.
    - `subClBy`: il existe une sous-classe d'implementation selon la valeur de cette propriété
    - `sync`: true si le document est _synchronisable_
    - `indexes: { p1_p2: TYPE, p3: TYPE ... }`
      - une entrée par _index_ donne, le nom de la propriété `p1` (ou `p1_`) ou le tuple `p2_p3`.
      - le premier index cité est la _clé primaire_, type `PKEY` (c'est la seule de ce type).
    p1_ : indique que p1 est un base64 ET n'a pas a être haché. 
    p1_p2_ : le dernier _ est ignoré.
  */
  constructor (svc: string, docCl: string, subClBy: string, sync: boolean, indexes: any) {
    this.svc = assertSvc(Syntax.svc(svc))
    this.docCl = Syntax.doc(docCl)
    if (DocClass.docClasses.has(this.fullName))
      assert(docCl, 'duplicatedocclass', this.fullName)
    this.subClBy = subClBy ? Syntax.prop(subClBy) : ''
    this.sync = sync

    for(const p in indexes) {
      const pt: propType = indexes[p]
      const nohash = p.endsWith('_')
      const name =  nohash ? p.substring(0, p.length - 1) : p
      assert(!this.indexes.has(name), 'duplicatedocclassprop', this.fullName + '.' + name)
      const tuple = name.split('_')
      for (const x of tuple) assert(Syntax.prop(x), 'docclasspropsyntax', this.fullName + '.' + x)
      assert(!(pt > propType.HKEY && tuple.length !== 1), 'tupleforbidden', this.fullName + '.' + p)
      assert(!((pt === propType.HKEY || pt === propType.HSET) && !this.sync), 'docclasssyncrequired', this.fullName + '.' + p)
      const idx =  { name, nohash, pt, tuple }
      this.indexes.set(p, idx)
      if (!this.pk && pt === propType.PKEY) this.pk = idx
    }
    assert(this.pk, 'docclasswithoutpk', this.fullName)
    
    DocClass.docClasses.set(this.fullName, this)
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
      case propType.INT : return obj[name] || 0
      case propType.FLOAT : return obj[name] || 0.0
      case propType.STRING : return obj[name] || ''
    }
    const np = idx.tuple.length
    if (idx.pt <= propType.HKEY) {
      // Proriété / tuple ayant des valeurs élémentaires
      const vals: string[] = new Array(np)
      for (let i = 0; i < idx.tuple.length; i++) {
        const n = idx.tuple[i]
        // @ts-expect-error
        const v = obj[n] || ''
        vals[i] = idx.nohash && np === 1 ? v : Crypt.shaS(v)
      }
      return np === 1 ? vals[0] : vals.sort().join(',') + ','
    }
    const v = obj[name]
    if (!v || (!Array.isArray(v))) return ''
    const vals: string[] = []
    for (const vx of v) vals.push(vx ? Crypt.shaS(vx) : '')
    return vals.sort().join(',') + ','
  }

  /* Construit et normalise un historique de valeurs :
    - before: historique avant du set: t2:v1,v2, t1:v3 t0:v4,v5,
    - value: valeur actuelle du set: v9,v8,v1
    - v : version: t3
  Retourne le nouvel historique: t3:v9,v8,v1, t2:v2, t1:v3, (t0 trop vieux disparaît de l'historique)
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
      const j = s.indexOf(':'); const t = parseInt(s.substring(0,i)); const a = s.substring(i + 1).split(',')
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
new Def('AS2', 'Publication', 'vs')
  .sel('autid', 0)
  .sel('sujets', 1)
  .credA(0, 'redac', '1')
  .credB(0, 'credaut', 0)
  .credC(0, 'redac', 'Auteur', 0, 'section')
  .end()

`Descr.def(svc: string, docCl: string, args: string)`
- `svc` : par exemple AS2
- `docCl` : classe de document de la définition
- `args` : une lettre `v` ou `s` pour chaque argument indiquant si l'argument est une _valeur_ ou un _set de valeurs_. 
  - par exemple `ass` signifie: 3 arguments, `$0` étant une valeur et `$1` et `$2` étant des sets de valeurs.

    new Def('Auteur', 'pk', 0) --> `Auteur:$0`
    new Def('Auteur', 'autid', 0) --> `Auteur/autid:$0`
    new Def('Publication', 'autid', 0, 'sujets', 1) --> `Publication/autid:$0/sujets:$1`

Pour la sélection principale et la secondaire (s'il y a lieu)
.sel('', 0)  --> `docCl/:$0`
.sel('sujets', 1)  --> `docCl/sujets:$1`

sel(tuple: string, iarg: number)
  - tuple: propriété / tuple sur lequel filter (ou '' si c'est la primary key)
  - iarg: indice de l'argument donnant la valeur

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
  static of (svc: string, name: string) : DefClass { 
    return assert(this.defClasses.get(svc + '/' + name), 'defclassnotfound', svc + '/' + name)
  }

  docClass: DocClass
  args: boolean[]
  ns: number = 0 // nombre de selections
  aidx: Idx[] = []
  iarg: number[] = []
  creds: DefCred[][] = []
  name: string = '' // Par exemple 'Publication/auteur:$0/sujets:$1'

  constructor (svc: string, docCl: string, args: string) {
    this.docClass = DocClass.of(svc, docCl)
    assert(!(args || (args.length > 3)), 'defargs', this.docClass.fullName)
    this.args = new Array(args.length)
    for (let i = 0; i < args.length; i++) this.args[i] = args.charAt(i) === 's'
  }

  sel (tuple: string, iarg: number) : DefClass {
    this.aidx[this.ns] = tuple ? this.docClass.idxOf(tuple) : this.docClass.pk
    this.iarg[this.ns] = assert((iarg >= 0 && iarg < this.args.length) ? iarg : false, 'defidxargs1', this.docClass.fullName + '.' + tuple)
    this.ns++
    return this
  }

  private credx (igrp: number, credName: string) : number {
    // TODO check credName
    let j = this.creds.length - 1
    assert(!(igrp < 0 || (igrp > j + 1)), 'defcredigrp', this.docClass.fullName + '[' + igrp + ']')
    if (igrp > j) { this.creds.push([]); j++ }
    return j
  }

  credA (igrp: number, credName: string, idc: string) : DefClass {
    const j = this.credx(igrp, credName) 
    const dc = new DefCred(DefCredType.A, credName)
    dc.idc = idc
    this.creds[j]?.push(dc)
    return this
  }

  credB (igrp: number, credName: string, iarg: number) : DefClass {
    const j = this.credx(igrp, credName) 
    const dc = new DefCred(DefCredType.B, credName)
    assert(!(iarg >= 0 && iarg < this.args.length), 'defcrediarg', this.docClass.fullName + '[' + igrp + ']')
    dc.iarg = iarg
    this.creds[j]?.push(dc)
    return this
  }

  credC (igrp: number, credName: string, docCl: string, iarg: number, tuple: string) : DefClass {
    const j = this.credx(igrp, credName) 
    const dc = new DefCred(DefCredType.B, credName)
    assert(!(iarg >= 0 && iarg < this.args.length), 'defcrediarg', this.docClass.fullName + '[' + igrp + ']')
    dc.iarg = iarg
    dc.docCl = DocClass.of(this.docClass.svc, docCl)
    dc.idx = dc.docCl.idxOf(tuple)
    this.creds[j]?.push(dc)
    return this
  }

  end () : DefClass {
    const x : string[]= [this.docClass.docCl]
    for (let i = 0; i < this.ns; i++) {
      const idx = this.aidx[i]
      // @ts-expect-error
      x.push((idx.pt === propType.PKEY ? '' : idx.tuple) + ':$' + this.iarg[i])
    }
    this.name = x.join('/')
    DefClass.defClasses.set(this.docClass.svc + '/' + this.name, this)
    return this
  }

  defId (args: string[]) : string {
    const x : string[]= [this.docClass.docCl]
    for (let i = 0; i < this.ns; i++) {
      const idx = this.aidx[i]
      // @ts-expect-error
      x.push((idx.pt === propType.PKEY ? '' : idx.tuple) + ':$' + args[i])
    }
    return x.join('/')
  }

}

