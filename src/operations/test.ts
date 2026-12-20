import { AOperation, register } from '../src-fw/base'

import { testSH, testECDH } from '../src-fw/crypt'

register('test', class OpTest extends AOperation {
  constructor() { super() }

  override init () { }

  override async run () {
    await testSH()
    await testECDH()
    this.result = { status: 'Crypt OK' }
  }
})
