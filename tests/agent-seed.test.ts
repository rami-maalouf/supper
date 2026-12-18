import { afterEach, describe, expect, test } from 'bun:test';
import { seedLane, watchCourierReply, watchCustomerRefund } from '../scripts/agent/seed-lane';
import { cleanup, launch, session } from './support';

afterEach(cleanup);

describe('CI lane fixture seeding and scripted counterparts', () => {
  test('kitchen-ipad seeds a pending Mina $20.28 refund and an active placed order', async () => {
    const api = launch();
    const result = await seedLane('kitchen-ipad', api.url.href);
    expect(result.orderIds).toHaveLength(2);

    const kitchen = await session(api, 'kitchen');
    const state = await kitchen.state();
    expect(state.orders).toHaveLength(2);

    const refundOrder = state.orders.find((o) => o.id === result.orderIds[0]);
    const activeOrder = state.orders.find((o) => o.id === result.orderIds[1]);
    expect(refundOrder?.status).toBe('delivered');
    expect(activeOrder?.status).toBe('placed');

    const minaShare = refundOrder?.shares?.find((s) => s.name === 'Mina');
    const margherita = minaShare?.lines.find((l) => l.itemId === 'margherita');
    expect(margherita?.state).toBe('reported');
    expect(margherita?.amount).toBe(2028);
  });

  test('courier-android seeds a released pickup and scripted host replies Meet outside', async () => {
    const api = launch();
    const result = await seedLane('courier-android', api.url.href);
    const orderId = result.orderIds[0]!;

    const courier2 = await session(api, 'courier');
    const initial = await courier2.state();
    const offer = initial.orders.find((o) => o.id === orderId);
    expect(offer?.status).toBe('ready');
    expect(offer?.delivery?.releases).toBe(1);

    const watcher = watchCourierReply(api.url.href, result.tokens.sam!, orderId, {
      pollMs: 25,
      timeoutMs: 5000,
      replyDelayMs: 0,
    });

    await courier2.send({ type: 'claim', orderId });
    await courier2.send({ type: 'pickup', orderId });
    await courier2.send({ type: 'reportIssue', orderId, issue: 'noAccess', attempt: 1 });

    const outcome = await watcher;
    expect(outcome.replied).toBe(true);

    const afterReply = await courier2.state();
    expect(afterReply.orders.find((o) => o.id === orderId)?.delivery?.reply).toBe('meetOutside');
  });

  test('customer-refund completes scripted fulfillment, refunds only Mina, and verifies Theo & Sam', async () => {
    const api = launch();
    const result = await seedLane('customer-refund', api.url.href);
    expect(result.groupCode).toMatch(/^[A-Z0-9]{6}$/);

    const watcher = watchCustomerRefund(
      api.url.href,
      {
        sam: result.tokens.sam!,
        theo: result.tokens.theo!,
        kitchen: result.tokens.kitchen!,
        courier: result.tokens.courier!,
      },
      result.groupCode!,
      { pollMs: 25, timeoutMs: 5000 },
    );

    const mina = await session(api, 'customer');
    let state = await mina.send({ type: 'joinGroup', code: result.groupCode!, name: 'Mina' });
    let version = state.group!.members.find((m) => m.me)!.version;
    state = await mina.send({
      type: 'setItems',
      code: result.groupCode!,
      lines: [
        { itemId: 'margherita', quantity: 1 },
        { itemId: 'lemonade', quantity: 1 },
      ],
      version,
    });
    version = state.group!.members.find((m) => m.me)!.version;
    await mina.send({
      type: 'setReady',
      code: result.groupCode!,
      ready: true,
      version,
      amount: 2588,
    });

    let deliveredOrderId: number | undefined;
    for (let i = 0; i < 40; i++) {
      const current = await mina.state();
      if (current.orders[0]?.status === 'delivered') {
        deliveredOrderId = current.orders[0].id;
        break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(deliveredOrderId).toBeDefined();

    await mina.send({
      type: 'reportMissing',
      orderId: deliveredOrderId!,
      itemId: 'margherita',
    });

    const assertions = await watcher;
    expect(assertions?.passed).toBe(true);
    expect(assertions?.sam).toEqual({ total: 2818, refunded: 0, net: 2818 });
    expect(assertions?.theo).toEqual({ total: 2028, refunded: 0, net: 2028 });
    expect(assertions?.mina).toEqual({ total: 2588, refunded: 2028, net: 560 });
  });
});
