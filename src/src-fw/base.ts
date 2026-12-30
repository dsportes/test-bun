import { encode } from '@msgpack/msgpack'

import config from '../config'
import Log from './log'

export type CodeLabel = [string, string]

const operations = new Map<string, Function>()
export function register (opName: string, fn: Function) {
  operations.set(opName, fn)
}

export function newOp (opName: string) {
  const f = operations.get(opName)
  // @ts-expect-error
  return f ? new f() : undefined
}

export abstract class AOperation {
  public args: any = {}
  public now: number = 0
  public opName: string = ''
  public baseUrl: string = ''
  public result: any = {}

  constructor () { }
  init () { }
  async run () {  }
}

export type SrvStatus = {
  now?: number,
  st: number,
  at: number,
  txt: string
}

export interface Row {
  _org?: string
  pk: string // primary key (hash)
  v: number // version: time de la dernière opération de création / maj / suppression
  maxLife?: number // time de fin de vie programmée par l'application (EPOCH en MINUTES)
  deleted?: boolean
  data: Uint8Array | null, // null si DELETED
}

/* Classe AppExc ********************************************************/
export class AppExc {
  /* codes:
  Détecté par l'application
  1: erreur fonctionnelle APP
  2: erreur fonctionnelle FW
  3: assertion FW - BUG: 
  4: assertion APP - BUG:
  8: FW : Exception technique DB / réseau
  9: APP: Exception technique DB / réseau
  10: FW : Exception technique DB / réseau : configuration suspectée
  11: APP: Exception technique DB / réseau : configuration suspectée
  99: Interruption actionnée par l'utilisateur

  Remonté d'un service - assertions 13...16 transmises à l'adiministarteur
  101: erreur fonctionnelle FW : non détectable par l'application
  102: erreur fonctionnelle APP : non détectable par l'application
  103: assertion FW - BUG: l'erreur fonctionnelle est censée avoir été bloquée par l'application
  104: assertion APP - BUG: l'erreur fonctionnelle est censée avoir été bloquée par l'application
  105: assertions FW - Données incohérentes non détectables par l'application
  106: assertions APP - Données incohérentes non détectables par l'application
  108: FW : Exception technique DB / réseau
  109: APP : Exception technique DB / réseau
  110: FW : Exception technique DB / réseau : configuration suspectée
  111: APP : Exception technique DB / réseau : configuration suspectée
  */

  static assertNN (x: any, name: string, args?: string[], op?: any, ) {
    if (x) return x
    const err = new Error()
    let i : number = err.stack?.indexOf('\n') || 0
    let s = err.stack?.substring(i + 1) || ''
    i = s.indexOf('\n')
    const stack = s.substring(i + 1).trim()
    const opn = op ? (typeof op === 'string' ? op : (op.opName || '')) : ''
    const a = args ? (Array.isArray(args) ? args : [args]) : []
    throw new AppExc(105, 'unexpected_null_object', opn, args || [], stack)
  }

  static assert (x: any, code: number, label: string, args: any, op?: any ) {
    if (x) return x
    const err = new Error()
    let i : number = err.stack?.indexOf('\n') || 0
    let s = err.stack?.substring(i + 1) || ''
    i = s.indexOf('\n')
    const stack = s.substring(i + 1).trim()
    const opn = op ? (typeof op === 'string' ? op : (op.opName || '')) : ''
    const a = args ? (Array.isArray(args) ? args : [args]) : []
    throw new AppExc(code, label, opn, a, stack)
  }

  public code: number
  public label: string
  public opName: string
  public org: string
  public stack: string
  public args: string[]

  static important = new Set([103, 104, 108, 109, 110, 111])

  constructor (code: number, label: string, op: any, args?: string[], stack?: string) {
    this.label = label
    this.code = code
    this.opName = typeof op === 'string' ? op : (op.opName || '')
    this.org = op && op['org'] ? op['org'] : ''
    this.args = args || []
    this.stack = stack || ''
    if (code > 103) Log.error(this.message)
    else { if (config.debugLevel > 0) Log.debug(this.toString()) }
  }

  serial () : Uint8Array { 
    return encode({
      code: this.code, 
      label: this.label, 
      opName: this.opName,
      org: this.org, 
      stack: this.stack, 
      args: this.args})
  }

  get message () { return 'AppExc: ' + this.code + ':' + this.label + 
    (this.opName ? '@' + this.opName + ':' : '') 
    + JSON.stringify(this.args || []) }

  toString () { return this.message + (this.stack ? '\n' + this.stack : '')}
}