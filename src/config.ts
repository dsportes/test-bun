const PROD = process.env.NODE_ENV === 'production'

export default {
  PROD,
  BUILD: 'v1.0',
  debugLevel: 3, // 0: aucun, 1: standard: 2: élevé 3: détail DB
  port: process.env.PORT || 8080,
  https: false,

  historyduration: 10,
}