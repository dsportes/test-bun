import Log from './src-fw/log'

// import { testSH, testECDH } from './src-fw/crypt'
import { setupSchema } from './as2/schema'
import { setupAS2Documents } from './as2/documents'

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
  setupAS2Documents()
} catch (e:any) {
  Log.error(e.toString())
}

/*
const msg = 'Hello via Bun!'
Log.info(msg)
*/
