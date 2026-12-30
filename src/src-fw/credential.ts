import { $Document, DocStatus } from '../src-fw/document'
import { DocClass } from './schema'

class Operation {
  svc: string = ''
  cache: any
}

export type Embed$Cred = {
  credId: string
  pubv: Uint8Array
  pubc: Uint8Array
  props: any
}

export class $Credential extends $Document {
  static release = 0

  credId: string = ''
  docCl: string = ''
  docPk: string = '' // clé primaire du document maitre
  cred?: Embed$Cred
  // En cache d'opération SEULEMENT sur détection de credential par authRecord
  embeddingDoc?: $Document
  get isEmbed () { return this.descriptor.embedCredName }
  get isValid () {
    const p = this.cred ? this.cred.props : undefined
    return p && (!p.limit || (p.limit * 60000) >= Date.now())
  }

  static async update (op: Operation, credId: string, docCl: string, 
    docPk: string, props: any): Promise<$Document | undefined> {

    const dt = DocClass.of(op.svc, docCl)
    let doc
    if (dt.embedCredName) {
      doc = !op.cache ? undefined : await op.cache.getDoc(docCl, { pk: docPk }) as $Document
      if (!doc || !doc.embedCreds || !doc.embedCreds[credId]) return undefined
      const cred = doc.embedCreds[credId]
      cred.props = props
    } else {
      doc = !op.cache ? undefined : await op.cache.getDoc('Credential', { credId, docCl }) as $Credential
      if (!doc) return undefined
      doc.maxLife = props['limit'] || 0
      if (doc.cred) doc.cred.props = props
    }
    doc._status = DocStatus.UPD
    return doc
  }

  /* Liste les credentials attribuables par un administrateur seulement TOCHECK !!!
  static async listManagers (op: Operation) : Promise<$Cred[]> {
    const lst: $Cred[] = []
    const sel: string[] | undefined = config.MANAGERS.get(op.svc)
    if (!sel) return lst
    const d = Registry.getDescriptor(op.svc, 'Credential')
    const selh: string[] = []
    for(const x of sel) 
      selh.push(d.getIdx({ docCl: x, docPk: '1' }, 'doc'))
    const n = (op.svc + '$Credential').toUpperCase()
    if (op.db) await op.db.selectDocs(n, 'doc', filter.IN, selh, '', 0, 
      (bin: Uint8Array) => {
        try {
          const c: any = decode(bin)
          const x = {
            credId: c.credId,
            svc: op.svc,
            org: op.org,
            docCl: c.docCl,
            docPk: c.docPk,
            props: c.cred.props
          }
          if (!x.props.limit || x.props.limit * 60000 > op.now)
            lst.push(x)
        } catch(e: any) {
          Log.error(e.toString())
        }    
      }) 
    return lst
  }
  */

  /* Liste les credentials NON embarqués d'un document donné par sa classe
  et les propriétés de sa pk.
  
  static async listByDoc (op: Operation, docCl: string, src: any) : Promise<$Cred[]> {
    const lst: $Cred[] = []
    const d = Registry.getDescriptorNX(op.svc, 'Credential') 
    if (!d) return lst
    const docPk = d.pkValue(src)
    const val = d.getIdx({ docCl, docPk }, 'doc')
    const n = (op.svc + '$Credential').toUpperCase()
    if (op.db) await op.db.selectDocs(n, 'doc', filter.EQ, val[0], '', 0, 
      (bin: Uint8Array) => {
        try {
          const c: any = decode(bin)
          const x = {
            credId: c.credId,
            svc: op.svc,
            org: op.org,
            docCl: c.docCl,
            docPk: c.docPk,
            props: c.cred.props
          }
          if (!x.props.limit || x.props.limit * 60000 > op.now)
            lst.push(x)
        } catch(e: any) {
          Log.error(e.toString())
        }
      })
    return lst
  }
  */

  /* Liste les credentials EMBARQUES d'un document donné par sa classe
  et les propriétés de sa pk.
  
  static async listByDocEmbed (op: Operation, docCl: string, src: Object) : Promise<$Cred[]> {
    const lst: $Cred[] = []
    const d = Registry.getDescriptor(op.svc, 'Credential')
    if (!d) return lst
    const pk = d.pkValue(src)
    const doc = !op.cache ? undefined : await op.cache.getDoc(docCl, { pk })
    const creds: $Cred[] = doc && doc.embedCreds ? Array.from(doc.embedCreds.values()) : []

    for (const c of creds)
      if (!c.props.limit || c.props.limit * 60000 > op.now)
        lst.push({
          credId: c.credId,
          svc: op.svc,
          org: op.org,
          docCl: docCl,
          docPk: pk,
          props: c.props
        })
    return lst
  }
  */

}
