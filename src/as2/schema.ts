import { declareSvc, EnumClass, PropType, DocClass, DefClass, stats } from '../src-fw/schema'
import Log from '../src-fw/log'

const svc = declareSvc('AS2')

new EnumClass(svc, 'section', 'Redaction')
// La liste des sections est déclarée par un utilisateur ayant un credential 'Redaction'

new EnumClass(svc, 'sujet', 'CoDir')
// La liste des sujets est déclarée par un utilisateur ayant un credential 'CoDir'

/*
    { pk: ['credId'], nohash: true, subClassBy: 'docCl' },
    undefined,
    new Map<string, idx>([
      ['doc', { type: propType.HASH, key: ['docCl', 'docPk'], nohash: true }],
    ])
*/

new DocClass(svc, 'Credential',
  { credId: PropType.K, credName_id: PropType.K})
  .subClassBy('credName')
  .nosync()

new DocClass(svc, 'Auteur',
  { autid: PropType.K, section: PropType.KD, nomAuteur: PropType.KHD })
  .embedCred('credaut')

new DocClass(svc, 'Publication',
  { pubid: PropType.K, autid: PropType.K, sujets: PropType.LD, volume: PropType.I})

new DocClass(svc, 'Note',
  { pubid_noteid: PropType.K, pubid: PropType.K, autid: PropType.K} )

/* Credentials pour accès à l'auteur (groupe 0):
  - soit appartenance au comité de rédaction (sans restriction par section)
  - soit détenteur du credential sur Auteur par son autid
  - soit appartenance au comité de rédaction restreint à une section pour les auteurs de celle-ci
*/
  new DefClass(svc, 'Publication', 'autid', 'sujets')
  .credA(0, 'redac', '1').credB(0, 'credaut', 0).credC(0, 'redac', 'Auteur', 0, 'section')

export function setupSchema () {
  Log.debug(stats())
}
