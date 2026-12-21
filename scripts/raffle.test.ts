import assert from "node:assert/strict";
import test from "node:test";
import type Stripe from "stripe";
import { closeDraw, runDraw, issueInlineTickets, issueTickets, previewOrigin } from "../lib/raffle";

test("live keys never enable preview checkout", () => {
  process.env.RAFFLE_TEST_ORIGIN = "http://localhost:3000";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_example";
  process.env.STRIPE_SECRET_KEY = "sk_live_example";
  assert.equal(previewOrigin(), undefined);
  process.env.STRIPE_SECRET_KEY = "sk_test_example";
  assert.equal(previewOrigin(), "http://localhost:3000");
});

test("reject invalid orders before writing tickets", async () => {
  const order = {
    livemode: false, metadata: { paymentKind: "raffle-preview", tickets: "3" },
    payment_status: "paid", currency: "cad", amount_total: 2500,
    customer_details: { email: "buyer@example.org" },
  };
  for (const change of [{ livemode: true }, { payment_status: "unpaid" },
    { currency: "usd" }, { amount_total: 1000 }, { metadata: {} }, { customer_details: null }]) {
    assert.equal(await issueTickets({ ...order, ...change } as Stripe.Checkout.Session), undefined);
  }
});

test("paid bundles issue stable ticket numbers on replay", async (t) => {
  const { DynamoDBDocumentClient } = await import("@aws-sdk/lib-dynamodb");
  process.env.AWS_REGION = "ca-central-1";
  const saved = new Map<string, Record<string, unknown>>();
  const state: Record<string, unknown> = {};
  type Input = {
    Key?: { sk: string };
    TransactItems?: [{ Put: { Item: { sk: string } } }, { Update: { ExpressionAttributeValues: Record<string, number> } }?];
    ExpressionAttributeValues?: Record<string, unknown>;
    ConditionExpression?: string;
  };
  t.mock.method(DynamoDBDocumentClient.prototype, "send", async ({ input }: { input: Input }) => {
    if (input.TransactItems) {
      const [put, update] = input.TransactItems;
      const item = put.Put.Item;
      assert.ok(!saved.has(item.sk));
      saved.set(item.sk, item);
      if (update) state.sequence = update.Update.ExpressionAttributeValues[":next"];
      return {};
    }
    const values = input.ExpressionAttributeValues;
    if (values?.[":now"]) state.closedAt = values[":now"];
    if (values?.[":winner"]) {
      assert.match(input.ConditionExpression!, /attribute_not_exists\(winner\)/);
      state.winner = values[":winner"];
    }
    if (input.Key) return { Item: input.Key.sk === "TEST" ? state : saved.get(input.Key.sk) };
    return { Items: Array.from(saved.values()) };
  });
  const issued = new Set<string>();
  for (const [count, cents] of [[1, 1000], [2, 2000], [3, 2500], [4, 3500], [5, 4500], [6, 5000], [7, 6000]]) {
    const order = {
      id: "cs_test_" + count + "abcdefghijklmnop",
      livemode: false, metadata: { paymentKind: "raffle-preview", tickets: String(count) },
      payment_status: "paid", currency: "cad", amount_total: cents,
      customer_details: { email: "buyer@example.org" },
    } as unknown as Stripe.Checkout.Session;
    const tickets = await issueTickets(order);
    assert.equal(new Set(tickets).size, count);
    for (const id of tickets!) {
      assert.equal(id, "NJE-T01-" + String(issued.size + 1).padStart(6, "0"));
      issued.add(id);
    }
    assert.deepEqual(await issueTickets(order), tickets);
  }
  assert.equal(saved.size, 7);
  const intent = { id: "pi_example", amount_received: 3500, status: "succeeded",
    metadata: { paymentKind: "raffle-inline", tickets: "4", playerId: "p1", playerName: "Test Player" }, currency: "cad",
    receipt_email: "buyer@example.org", livemode: false } as unknown as Stripe.PaymentIntent;
  assert.equal(await issueInlineTickets({ ...intent, status: "processing" }), undefined);
  assert.equal(await issueInlineTickets({ ...intent, amount_received: 1000 }), undefined);
  assert.equal(await issueInlineTickets({ ...intent, livemode: true }), undefined);
  const inline = await issueInlineTickets(intent);
  assert.equal(inline?.length, 4);
  assert.equal(saved.get(intent.id)?.playerId, "p1");
  assert.equal(saved.get(intent.id)?.playerName, "Test Player");
  assert.deepEqual(await issueInlineTickets(intent), inline);
  inline?.forEach(ticket => issued.add(ticket));
  assert.equal(saved.size, 8);
  await runDraw();
  assert.ok(!state.winner);
  await closeDraw();
  const late = await issueTickets({
    id: "cs_test_late", metadata: { paymentKind: "raffle-preview", tickets: "1" },
    livemode: false, currency: "cad", amount_total: 1000, payment_status: "paid",
    customer_details: { email: "late@example.org" },
  } as unknown as Stripe.Checkout.Session);
  assert.deepEqual(late, []);
  await runDraw();
  const winner = state["winner"] as unknown as { ticket: string; entries: number };
  assert.equal(winner.entries, 32);
  assert.ok(issued.has(winner.ticket));
  await runDraw();
  assert.equal(state.winner, winner);
});

test("pot sums paid orders across result pages", async t => {
  const { DynamoDBDocumentClient } = await import("@aws-sdk/lib-dynamodb");
  const { potTotal } = await import("../lib/raffle");
  process.env.AWS_REGION = "ca-central-1";
  t.mock.method(DynamoDBDocumentClient.prototype, "send", async ({ input }: { input: { ExclusiveStartKey?: unknown } }) =>
    input.ExclusiveStartKey ? { Items: [{ amountCents: 2500, tickets: ["a","b","c"] }] } :
      { Items: [{ amountCents: 1000, tickets: ["legacy"] }], LastEvaluatedKey: { sk: "first" } });
  assert.equal(await potTotal(), 3500);
});
