import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Command, Role, State } from '../../src/domain/model';
import { money } from '../../src/domain/model';

export type FixtureName = 'diff-ios' | 'courier-android' | 'kitchen-ipad' | 'customer-refund';

export type SeedResult = {
  fixture: FixtureName;
  apiUrl: string;
  groupCode?: string;
  orderIds: number[];
  scriptedActions: string[];
  tokens: Record<string, string>;
};

export type CounterpartAssertions = {
  orderId: number;
  sam: { total: number; refunded: number; net: number };
  theo: { total: number; refunded: number; net: number };
  mina: { total: number; refunded: number; net: number };
  passed: boolean;
};

class ApiClient {
  constructor(
    readonly baseUrl: string,
    readonly token: string,
  ) {}

  async state(): Promise<State> {
    const res = await fetch(`${this.baseUrl.replace(/\/$/, '')}/state`, {
      headers: { Authorization: `Bearer ${this.token}` },
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`GET /state failed (${res.status}): ${JSON.stringify(data)}`);
    return data as State;
  }

  async send(command: Command): Promise<State> {
    const res = await fetch(`${this.baseUrl.replace(/\/$/, '')}/commands`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
    });
    const data = await res.json();
    if (!res.ok)
      throw new Error(`POST /commands ${command.type} failed (${res.status}): ${JSON.stringify(data)}`);
    return data as State;
  }
}

async function createSession(baseUrl: string, role: Role, code = ''): Promise<ApiClient> {
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role, code }),
  });
  const data = (await res.json()) as { token?: string; error?: string };
  if (!res.ok || !data.token) {
    throw new Error(`POST /session (${role}) failed (${res.status}): ${data.error ?? 'unknown'}`);
  }
  return new ApiClient(baseUrl, data.token);
}

async function seedSplitGroupOrder(apiUrl: string, code = '') {
  const sam = await createSession(apiUrl, 'customer', code);
  const theo = await createSession(apiUrl, 'customer', code);
  const mina = await createSession(apiUrl, 'customer', code);

  let state = await sam.send({
    type: 'startGroup',
    name: 'Sam',
    address: '55 Stewart St',
    split: true,
  });
  const groupCode = state.group?.code;
  if (!groupCode) throw new Error('Expected group code from startGroup.');

  const samVersion = state.group!.members.find((m) => m.me)!.version;
  await sam.send({
    type: 'setItems',
    code: groupCode,
    lines: [{ itemId: 'pepperoni', quantity: 1 }],
    version: samVersion,
  });

  state = await theo.send({ type: 'joinGroup', code: groupCode, name: 'Theo' });
  let theoVersion = state.group!.members.find((m) => m.me)!.version;
  state = await theo.send({
    type: 'setItems',
    code: groupCode,
    lines: [{ itemId: 'margherita', quantity: 1 }],
    version: theoVersion,
  });
  theoVersion = state.group!.members.find((m) => m.me)!.version;
  await theo.send({
    type: 'setReady',
    code: groupCode,
    ready: true,
    version: theoVersion,
    amount: 2028,
  });

  state = await mina.send({ type: 'joinGroup', code: groupCode, name: 'Mina' });
  let minaVersion = state.group!.members.find((m) => m.me)!.version;
  state = await mina.send({
    type: 'setItems',
    code: groupCode,
    lines: [
      { itemId: 'margherita', quantity: 1 },
      { itemId: 'lemonade', quantity: 1 },
    ],
    version: minaVersion,
  });
  minaVersion = state.group!.members.find((m) => m.me)!.version;
  await mina.send({
    type: 'setReady',
    code: groupCode,
    ready: true,
    version: minaVersion,
    amount: 2588,
  });

  const latestSam = await sam.state();
  const placed = await sam.send({
    type: 'placeGroup',
    code: groupCode,
    version: latestSam.group!.version,
  });
  const orderId = placed.orders[0]?.id;
  if (!orderId) throw new Error('Expected order ID after placeGroup.');

  return { sam, theo, mina, groupCode, orderId };
}

export async function seedLane(
  fixture: FixtureName,
  apiUrl: string,
  rehearsalCode = '',
): Promise<SeedResult> {
  const scriptedActions: string[] = [];

  if (fixture === 'diff-ios') {
    const kitchen = await createSession(apiUrl, 'kitchen', rehearsalCode);
    const courier = await createSession(apiUrl, 'courier', rehearsalCode);
    const customer = await createSession(apiUrl, 'customer', rehearsalCode);

    const runTag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const first = await customer.send({
      type: 'place',
      address: '55 Stewart St',
      requestId: `seed-diff-1-${runTag}`,
      lines: [
        { itemId: 'pepperoni', quantity: 1 },
        { itemId: 'lemonade', quantity: 1 },
      ],
    });
    const deliveredId = first.orders[0]!.id;
    await kitchen.send({ type: 'accept', orderId: deliveredId });
    await kitchen.send({ type: 'ready', orderId: deliveredId });
    await courier.send({ type: 'claim', orderId: deliveredId });
    await courier.send({ type: 'pickup', orderId: deliveredId });
    await courier.send({ type: 'deliver', orderId: deliveredId, attempt: 1 });

    const second = await customer.send({
      type: 'place',
      address: '18 Yorkville Ave',
      requestId: `seed-diff-2-${runTag}`,
      lines: [{ itemId: 'margherita', quantity: 1 }],
    });
    const readyId = second.orders[0]!.id;
    await kitchen.send({ type: 'accept', orderId: readyId });
    await kitchen.send({ type: 'ready', orderId: readyId });

    scriptedActions.push(
      `Scripted HTTP customer placed Order #${deliveredId} and kitchen + courier completed delivery (history fixture).`,
      `Scripted HTTP customer placed Order #${readyId} and kitchen marked it ready (live pickup & kitchen queue fixture).`,
    );
    return {
      fixture,
      apiUrl,
      orderIds: [deliveredId, readyId],
      scriptedActions,
      tokens: { customer: customer.token, kitchen: kitchen.token, courier: courier.token },
    };
  }

  if (fixture === 'courier-android') {
    const { sam, theo, mina, groupCode, orderId } = await seedSplitGroupOrder(
      apiUrl,
      rehearsalCode,
    );
    const kitchen = await createSession(apiUrl, 'kitchen', rehearsalCode);
    const firstCourier = await createSession(apiUrl, 'courier', rehearsalCode);

    await kitchen.send({ type: 'accept', orderId });
    await kitchen.send({ type: 'ready', orderId });
    await firstCourier.send({ type: 'claim', orderId });
    await firstCourier.send({ type: 'release', orderId });

    scriptedActions.push(
      `Scripted HTTP customers (Sam, Theo, Mina) created and placed split group Order #${orderId} (code ${groupCode}, $74.34).`,
      `Scripted HTTP kitchen accepted Order #${orderId} and marked it ready for pickup.`,
      `Scripted HTTP Courier 1 claimed Order #${orderId} and released it before pickup so Courier 2 (the Android simulator) receives a reassigned pickup.`,
      `Scripted HTTP Host (Sam) watcher will reply "Meet outside" once the Android simulator reports "No building access".`,
    );
    return {
      fixture,
      apiUrl,
      groupCode,
      orderIds: [orderId],
      scriptedActions,
      tokens: {
        sam: sam.token,
        theo: theo.token,
        mina: mina.token,
        kitchen: kitchen.token,
        firstCourier: firstCourier.token,
      },
    };
  }

  if (fixture === 'kitchen-ipad') {
    const { sam, theo, mina, groupCode, orderId: refundOrderId } = await seedSplitGroupOrder(
      apiUrl,
      rehearsalCode,
    );
    const kitchen = await createSession(apiUrl, 'kitchen', rehearsalCode);
    const courier = await createSession(apiUrl, 'courier', rehearsalCode);
    const solo = await createSession(apiUrl, 'customer', rehearsalCode);

    await kitchen.send({ type: 'accept', orderId: refundOrderId });
    await kitchen.send({ type: 'ready', orderId: refundOrderId });
    await courier.send({ type: 'claim', orderId: refundOrderId });
    await courier.send({ type: 'pickup', orderId: refundOrderId });
    await courier.send({ type: 'deliver', orderId: refundOrderId, attempt: 1 });
    await mina.send({ type: 'reportMissing', orderId: refundOrderId, itemId: 'margherita' });

    const placed = await solo.send({
      type: 'place',
      address: '22 King St W',
      requestId: `seed-kitchen-active-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      lines: [
        { itemId: 'mushroom', quantity: 1 },
        { itemId: 'caesar', quantity: 1 },
      ],
    });
    const activeOrderId = placed.orders[0]!.id;

    scriptedActions.push(
      `Scripted HTTP customers (Sam, Theo, Mina) placed split group Order #${refundOrderId} (code ${groupCode}, $74.34); kitchen and courier completed delivery.`,
      `Scripted HTTP Mina reported her Margherita ($20.28) missing on Order #${refundOrderId}, leaving a pending refund awaiting Kitchen approval on the iPad simulator.`,
      `Scripted HTTP customer placed Order #${activeOrderId} (Wild mushroom + House Caesar) in "placed" state for active queue verification.`,
    );
    return {
      fixture,
      apiUrl,
      groupCode,
      orderIds: [refundOrderId, activeOrderId],
      scriptedActions,
      tokens: {
        sam: sam.token,
        theo: theo.token,
        mina: mina.token,
        kitchen: kitchen.token,
        courier: courier.token,
      },
    };
  }

  // customer-refund
  const sam = await createSession(apiUrl, 'customer', rehearsalCode);
  const theo = await createSession(apiUrl, 'customer', rehearsalCode);
  const kitchen = await createSession(apiUrl, 'kitchen', rehearsalCode);
  const courier = await createSession(apiUrl, 'courier', rehearsalCode);

  let state = await sam.send({
    type: 'startGroup',
    name: 'Sam',
    address: '55 Stewart St',
    split: true,
  });
  const groupCode = state.group?.code;
  if (!groupCode) throw new Error('Expected group code from startGroup.');

  const samVersion = state.group!.members.find((m) => m.me)!.version;
  await sam.send({
    type: 'setItems',
    code: groupCode,
    lines: [{ itemId: 'pepperoni', quantity: 1 }],
    version: samVersion,
  });

  state = await theo.send({ type: 'joinGroup', code: groupCode, name: 'Theo' });
  let theoVersion = state.group!.members.find((m) => m.me)!.version;
  state = await theo.send({
    type: 'setItems',
    code: groupCode,
    lines: [{ itemId: 'margherita', quantity: 1 }],
    version: theoVersion,
  });
  theoVersion = state.group!.members.find((m) => m.me)!.version;
  await theo.send({
    type: 'setReady',
    code: groupCode,
    ready: true,
    version: theoVersion,
    amount: 2028,
  });

  scriptedActions.push(
    `Scripted HTTP Host (Sam) started split-by-item group ${groupCode} and added Hot honey pepperoni.`,
    `Scripted HTTP Guest (Theo) joined group ${groupCode}, added Margherita, and approved $20.28.`,
    `Background counterpart watcher will place the group order as Sam, fulfill it via Kitchen + Courier once Mina (the iPhone simulator) approves $25.88, and confirm Mina's $20.28 refund in Kitchen once Mina reports Margherita missing.`,
  );
  return {
    fixture,
    apiUrl,
    groupCode,
    orderIds: [],
    scriptedActions,
    tokens: {
      sam: sam.token,
      theo: theo.token,
      kitchen: kitchen.token,
      courier: courier.token,
    },
  };
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function watchCourierReply(
  apiUrl: string,
  samToken: string,
  orderId: number,
  options: { pollMs?: number; timeoutMs?: number; replyDelayMs?: number; logPath?: string } = {},
) {
  const { pollMs = 400, timeoutMs = 600_000, replyDelayMs = 4000, logPath } = options;
  const sam = new ApiClient(apiUrl, samToken);
  const deadline = Date.now() + timeoutMs;
  const events: string[] = [];

  while (Date.now() < deadline) {
    const state = await sam.state();
    const order = state.orders.find((o) => o.id === orderId);
    if (order?.delivery?.issue && !order.delivery.reply) {
      if (replyDelayMs > 0) await sleep(replyDelayMs);
      await sam.send({
        type: 'reply',
        orderId,
        reply: 'meetOutside',
        attempt: order.delivery.attempt,
      });
      const entry = `- Scripted HTTP Host (Sam) replied \`meetOutside\` to Order #${orderId} after simulator reported \`${order.delivery.issue}\`.`;
      events.push(entry);
      if (logPath) writeText(logPath, `${events.join('\n')}\n`);
      return { replied: true, events };
    }
    if (order?.status === 'delivered') return { replied: false, events };
    await sleep(pollMs);
  }
  return { replied: false, events };
}

export async function watchCustomerRefund(
  apiUrl: string,
  tokens: { sam: string; theo: string; kitchen: string; courier: string },
  groupCode: string,
  options: { pollMs?: number; timeoutMs?: number; logPath?: string; assertionsPath?: string } = {},
): Promise<CounterpartAssertions | null> {
  const { pollMs = 400, timeoutMs = 600_000, logPath, assertionsPath } = options;
  const sam = new ApiClient(apiUrl, tokens.sam);
  const theo = new ApiClient(apiUrl, tokens.theo);
  const kitchen = new ApiClient(apiUrl, tokens.kitchen);
  const courier = new ApiClient(apiUrl, tokens.courier);
  const deadline = Date.now() + timeoutMs;
  const events: string[] = [];
  const log = (line: string) => {
    events.push(line);
    if (logPath) writeText(logPath, `${events.join('\n')}\n`);
  };

  let orderId: number | undefined;

  while (Date.now() < deadline && orderId === undefined) {
    const state = await sam.state();
    const group = state.group;
    if (group && group.code === groupCode) {
      const mina = group.members.find((m) => m.name.toLowerCase() === 'mina');
      const guestsReady =
        mina !== undefined && group.members.filter((m) => !m.host).every((m) => m.ready);
      if (guestsReady) {
        const placed = await sam.send({
          type: 'placeGroup',
          code: groupCode,
          version: group.version,
        });
        orderId = placed.orders[0]?.id;
        if (!orderId) throw new Error('Expected order ID from scripted placeGroup.');
        log(`- Scripted HTTP Host (Sam) placed split group Order #${orderId} ($74.34) after Mina approved.`);

        await kitchen.send({ type: 'accept', orderId });
        await kitchen.send({ type: 'ready', orderId });
        log(`- Scripted HTTP Kitchen accepted Order #${orderId} and marked it ready.`);

        await courier.send({ type: 'claim', orderId });
        await courier.send({ type: 'pickup', orderId });
        await courier.send({ type: 'deliver', orderId, attempt: 1 });
        log(`- Scripted HTTP Courier claimed, picked up, and delivered Order #${orderId}.`);
        break;
      }
    }
    await sleep(pollMs);
  }

  if (orderId === undefined) return null;

  while (Date.now() < deadline) {
    const kitchenState = await kitchen.state();
    const order = kitchenState.orders.find((o) => o.id === orderId);
    const minaShare = order?.shares?.find((s) => s.name.toLowerCase() === 'mina');
    const reported = minaShare?.lines.find(
      (line) => line.itemId === 'margherita' && line.state === 'reported',
    );
    if (reported && minaShare) {
      await kitchen.send({
        type: 'refund',
        orderId,
        itemId: 'margherita',
        name: minaShare.name,
      });
      log(
        `- Scripted HTTP Kitchen confirmed ${minaShare.name}'s ${money(reported.amount)} Margherita refund on Order #${orderId}.`,
      );

      const [samState, theoState] = await Promise.all([sam.state(), theo.state()]);
      const samOrder = samState.orders.find((o) => o.id === orderId);
      const theoOrder = theoState.orders.find((o) => o.id === orderId);
      const samShare = samOrder?.shares?.find((s) => s.name === 'Sam');
      const theoShare = theoOrder?.shares?.find((s) => s.name === 'Theo');
      const updatedKitchenOrder = (await kitchen.state()).orders.find((o) => o.id === orderId);
      const updatedMina = updatedKitchenOrder?.shares?.find(
        (s) => s.name.toLowerCase() === 'mina',
      );

      const toSummary = (share?: { total: number; refunded: number }) => ({
        total: share?.total ?? -1,
        refunded: share?.refunded ?? -1,
        net: (share?.total ?? -1) - (share?.refunded ?? 0),
      });

      const assertions: CounterpartAssertions = {
        orderId,
        sam: toSummary(samShare),
        theo: toSummary(theoShare),
        mina: toSummary(updatedMina),
        passed:
          samShare?.total === 2818 &&
          samShare?.refunded === 0 &&
          theoShare?.total === 2028 &&
          theoShare?.refunded === 0 &&
          updatedMina?.total === 2588 &&
          updatedMina?.refunded === 2028,
      };
      log(
        `- Verified counterpart receipts via HTTP API: Sam ${money(assertions.sam.net)} (refunded ${money(assertions.sam.refunded)}), Theo ${money(assertions.theo.net)} (refunded ${money(assertions.theo.refunded)}), Mina ${money(assertions.mina.net)} (refunded ${money(assertions.mina.refunded)}).`,
      );
      if (assertionsPath) writeText(assertionsPath, `${JSON.stringify(assertions, null, 2)}\n`);
      return assertions;
    }
    await sleep(pollMs);
  }
  return null;
}

function writeText(path: string, content: string) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, 'utf8');
}

function formatFixtureMarkdown(result: SeedResult) {
  const lines = [
    '## Seeded fixture & scripted counterparts',
    '',
    `- Lane fixture: \`${result.fixture}\``,
    `- Backend: Supper order service (\`${result.apiUrl}\`)`,
  ];
  if (result.groupCode) lines.push(`- Active group code to join: \`${result.groupCode}\``);
  if (result.orderIds.length) {
    lines.push(`- Seeded order IDs: ${result.orderIds.map((id) => `#${id}`).join(', ')}`);
  }
  lines.push('', 'Scripted HTTP API counterpart actions (not driven by a separate simulator):');
  for (const action of result.scriptedActions) lines.push(`- ${action}`);
  lines.push('');
  return lines.join('\n');
}

async function main() {
  const [command, arg] = process.argv.slice(2);
  const apiUrl = process.env.SUPPER_API_URL ?? 'http://127.0.0.1:8787';
  const outDir = process.env.AGENT_OUTPUT_DIR ?? 'agent-output';
  const rehearsalCode = process.env.SUPPER_CODE ?? '';

  if (command === 'seed') {
    const fixture = arg as FixtureName;
    if (!['diff-ios', 'courier-android', 'kitchen-ipad', 'customer-refund'].includes(fixture)) {
      console.error(
        'Usage: bun scripts/agent/seed-lane.ts seed <diff-ios|courier-android|kitchen-ipad|customer-refund>',
      );
      process.exit(2);
    }
    const result = await seedLane(fixture, apiUrl, rehearsalCode);
    writeText(join(outDir, 'seeded-fixture.md'), formatFixtureMarkdown(result));
    writeText(join(outDir, 'counterparts.json'), `${JSON.stringify(result, null, 2)}\n`);
    console.log(`Seeded ${fixture}${result.groupCode ? ` (code ${result.groupCode})` : ''}.`);
    return;
  }

  if (command === 'watch') {
    const data = JSON.parse(readFileSync(join(outDir, 'counterparts.json'), 'utf8')) as SeedResult;
    if (data.fixture === 'courier-android') {
      await watchCourierReply(apiUrl, data.tokens.sam!, data.orderIds[0]!, {
        logPath: join(outDir, 'counterpart-log.md'),
      });
      return;
    }
    if (data.fixture === 'customer-refund') {
      await watchCustomerRefund(
        apiUrl,
        {
          sam: data.tokens.sam!,
          theo: data.tokens.theo!,
          kitchen: data.tokens.kitchen!,
          courier: data.tokens.courier!,
        },
        data.groupCode!,
        {
          logPath: join(outDir, 'counterpart-log.md'),
          assertionsPath: join(outDir, 'counterpart-assertions.json'),
        },
      );
      return;
    }
    console.log(`No background watcher needed for fixture '${data.fixture}'.`);
    return;
  }

  console.error('Usage: bun scripts/agent/seed-lane.ts <seed|watch> [fixture]');
  process.exit(2);
}

if (import.meta.main) {
  await main();
}
