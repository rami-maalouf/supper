import { Database } from 'bun:sqlite';
import { OrderEngine } from './engine';

export class OrderStore extends OrderEngine {
  constructor(filename: string) {
    const db = new Database(filename, { create: true, strict: true });
    db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
    `);
    super(db);
  }
}
