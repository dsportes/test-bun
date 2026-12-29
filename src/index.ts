import Log from './src-fw/log'

// import { testSH, testECDH } from './src-fw/crypt'
import { setupSchema } from './schema'

try {
  /*
  Log.info('Test SH ...')
  await testSH()
  Log.info('Test SH - OK')
  Log.info('Test ECDH ...')
  await testECDH()
  Log.info('Test ECDH - OK')
  */
  setupSchema()
} catch (e:any) {
  Log.error(e.toString())
}

/*
const msg = 'Hello via Bun!'
Log.info(msg)
*/
