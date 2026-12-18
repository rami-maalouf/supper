import { DurableObject } from 'cloudflare:workers';
import type { Database } from 'bun:sqlite';
import { OrderEngine } from '../server/engine';
import { RequestError, record } from '../server/input';

interface Env {
  SUPPER_STORE: DurableObjectNamespace<SupperStore>;
  SUPPER_CODE?: string;
}

// Adapts Cloudflare Durable Object synchronous SQLite storage to the subset of
// bun:sqlite's Database API used by Supper's OrderEngine.
function createDurableDb(storage: DurableObjectStorage): Database {
  const sql = storage.sql;
  const adapter = {
    exec(script: string) {
      sql.exec(script);
    },
    close() {},
    query(statement: string) {
      return {
        get(...params: unknown[]) {
          const rows = sql.exec(statement, ...params).toArray();
          return rows[0] ?? null;
        },
        all(...params: unknown[]) {
          return sql.exec(statement, ...params).toArray();
        },
        run(...params: unknown[]) {
          sql.exec(statement, ...params);
          const meta = sql
            .exec<{ changes: number; id: number }>(
              'SELECT changes() AS changes, last_insert_rowid() AS id',
            )
            .one();
          return {
            changes: Number(meta.changes),
            lastInsertRowid: Number(meta.id),
          };
        },
      };
    },
    transaction<T>(fn: () => T) {
      const run = () => storage.transactionSync(fn);
      run.immediate = run;
      return run;
    },
  };
  return adapter as unknown as Database;
}

async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  if (req.headers.get('content-type')?.split(';')[0]?.trim() !== 'application/json') {
    throw new RequestError(415, 'Send JSON with Content-Type application/json.');
  }
  try {
    return record(await req.json());
  } catch {
    throw new RequestError(400, 'Send a valid JSON object.');
  }
}

export class SupperStore extends DurableObject<Env> {
  private readonly engine: OrderEngine;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.engine = new OrderEngine(createDurableDb(ctx.storage));
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const headers = new Headers({
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': req.headers.get('origin') || '*',
      Vary: 'Origin',
    });
    const respond = (data: unknown, status = 200) => Response.json(data, { headers, status });

    if (req.method === 'OPTIONS') {
      headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      headers.set('Access-Control-Max-Age', '600');
      return new Response(null, { status: 204, headers });
    }

    try {
      if (req.method === 'GET' && url.pathname === '/health') return respond({ ok: true });
      if (req.method === 'POST' && url.pathname === '/session') {
        const input = await readJsonBody(req);
        if (this.env.SUPPER_CODE && input.code !== this.env.SUPPER_CODE) {
          throw new RequestError(403, 'Check your rehearsal code.');
        }
        return respond(this.engine.createSession(input.role));
      }
      if (
        (req.method === 'GET' && url.pathname === '/state') ||
        (req.method === 'POST' && url.pathname === '/commands')
      ) {
        const token = req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
        const session = this.engine.session(token);
        if (req.method === 'GET') return respond(this.engine.state(session));
        return respond(this.engine.command(session, await readJsonBody(req)));
      }
      return respond({ error: 'Route not found.' }, 404);
    } catch (error) {
      if (error instanceof RequestError) return respond({ error: error.message }, error.status);
      console.error('Supper Worker failed:', error);
      return respond({ error: "Couldn't complete this request. Try again." }, 500);
    }
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const ns = url.pathname.match(/^\/ns\/([A-Za-z0-9_-]{1,64})(\/.*)?$/);
    if (ns) {
      const stub = env.SUPPER_STORE.getByName(ns[1]);
      const rewritten = new URL(req.url);
      rewritten.pathname = ns[2] || '/';
      return stub.fetch(new Request(rewritten.toString(), req));
    }
    const stub = env.SUPPER_STORE.getByName('default');
    return stub.fetch(req);
  },
};
