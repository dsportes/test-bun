
import { type Row } from './base'
export enum updType { SET, CREATE, UPDATE }

export class DBabstract {

  writeRow (u: updType, dbName: string, row: Row) {
  }
  deleteRow (dbName: string, pk: string) {
  }

}