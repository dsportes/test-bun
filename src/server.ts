import { encode, decode } from '@msgpack/msgpack'

import Log from './src-fw/log'
import config from './config'
import { AppExc, newOp } from './src-fw/base'

// Enregistrement des opérations
import { } from './operations/test'

const cors = (response: Response) : Response => {
  response.headers.set('Access-Control-Allow-Origin', '*')
  response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
  response.headers.set('Access-Control-Allow-Headers', 'Origin, Content-Type, Accept')
  return response
}

const ctype = (response: Response, ct?: string) : Response => {
  response.headers.set('Content-Type', ct || 'application/octet-stream')
  return response
}

const doOp = async (body: Uint8Array, baseUrl: string) : Promise<Response> => {
  let args: any
  let opName: string = ''
  try { 
    args = decode(body)
    opName = args['opName']
  } catch (e: any) { 
    const ex = new AppExc(105, 'arguments_notdecodable', '.', [e.toString()])
    return ctype(new Response(ex.serial(), { status: 401 }))
  }

  try {
    const op = newOp(opName)
    if (!op)
      throw new AppExc(105, 'unknown_operation', opName)
    if (config.debugLevel >= 2)
      Log.info(opName + ' started')
    op.now = Date.now()
    op.args = args
    op.opName = opName
    op.baseUrl = baseUrl
    op.init()
    await op.run()
    if (config.debugLevel >= 2)
      Log.info(opName + ' finished')
    return new Response(encode(op.result || { status: 'OK' }), { status: 200 })
  } catch(exc: any) {
    if (config.debugLevel >= 2)
      Log.info(opName + ' terminated on exception')
    let b: Uint8Array
    if (exc instanceof AppExc) b = exc.serial()
    else {
      const e2 = new AppExc(105, 'unexpected_exception', null, [exc.message], exc.stack || '')
      b = e2.serial()
    }
    return ctype(new Response(b, { status: 402 }))
  }
}

const server = Bun.serve({
  port: config.port,

  tls: config.https ? {
    cert: Bun.file("./cert/cert.pem"),
    key: Bun.file("./cert/key.pem")
  } : undefined,

  routes: {
    // "/": { OPTIONS: () => cors(new Response(''))},
    '/favicon.ico': 
      Bun.file('./favicon.ico'),
    '/robots.txt': {
      GET: () => cors(new Response('User-agent: *\nDisallow: /\n'))
    },
    '/ping': {
      GET: () => cors(new Response(new Date().toISOString() + ' ' + config.BUILD))
    },
    '/op/': {
      POST: async (req) => {
        const url = new URL(req.url)
        const baseUrl = url.protocol + '//' + url.host
        const body = await req.bytes()
        return cors(await doOp(body, baseUrl))
      },
      OPTIONS: () => 
        cors(new Response(''))
    }
  },

  // fallback for unmatched routes:
  fetch(req) {
    return new Response('Not Found', { status: 404 });
  }
})

Log.info(`Server running at ${server.url}`)
