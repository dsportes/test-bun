import { type CacheItem } from './opcache'

export class Operation {
  db: any
  opName: string = ''
  org: string = ''
  svc: string = ''
  now: number = 0
  private updates: CacheItem[] = []
  private get hasUpdates() : boolean { return this.updates.length !== 0 }

  setUpdates (cis: CacheItem[]) { this.updates = cis }
  
}