import { declareSvc, EnumClass, PropType, DocClass, DefClass, stats } from './src-fw/schema'
import Log from './src-fw/log'

// enum PropType { PKEY, KEY, HKEY, SET, HSET, INT, FLOAT, STRING }

const svc = declareSvc('AS2')

new EnumClass(svc, 'section', 'Redaction')
// La liste des sections est déclarée par un utilisateur ayant un credential 'Redaction'

new EnumClass(svc, 'sujet', 'CoDir')
// La liste des sujets est déclarée par un utilisateur ayant un credential 'CoDir'

new DocClass(svc, 'Auteur', '', true,
  { autid_: PropType.PKEY, section: PropType.KEY, nomAuteur: PropType.KEY })

new DocClass(svc, 'Publication', '', true,
  { pubid_: PropType.PKEY, autid: PropType.KEY, sujets: PropType.HSET, volume: PropType.INT})

new DocClass(svc, 'Note', '', true,
  { pubid_noteid: PropType.PKEY, pubid: PropType.KEY, autid: PropType.KEY} )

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
