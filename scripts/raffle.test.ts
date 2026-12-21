import assert from "node:assert/strict";
import test from "node:test";
import type Stripe from "stripe";
import { closeDraw, runDraw, issueInlineTickets, issueTickets, previewOrigin } from "../lib/raffle";

test("valid Stripe keys enable raffle checkout origin", () => {
  process.env.RAFFLE_TEST_ORIGIN = "http://localhost:3000";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_example";
  process.env.STRIPE_SECRET_KEY = "sk_live_example";
  assert.equal(previewOrigin(), "http://localhost:3000");
  process.env.STRIPE_SECRET_KEY = "sk_test_example";
  assert.equal(previewOrigin(), "http://localhost:3000");
});

test("reject invalid orders before writing tickets", async () => {
  const order = {
    livemode: false, metadata: { paymentKind: "raffle-preview", tickets: "3" },
    payment_status: "paid", currency: "cad", amount_total: 2500,
    customer_details: { email: "buyer@example.org" },
  };
  for (const change of [{ payment_status: "unpaid" },
    { currency: "usd" }, { amount_total: 1000 }, { metadata: {} }, { customer_details: null }]) {
    assert.equal(await issueTickets({ ...order, ...change } as Stripe.Checkout.Session), undefined);
  }
});

test("paid bundles issue stable ticket numbers on replay", async (t) => {
  const { DynamoDBDocumentClient } = await import("@aws-sdk/lib-dynamodb");
  process.env.AWS_REGION = "ca-central-1";
  const saved = new Map<string, Record<string, unknown>>();
  const states = new Map<string, Record<string, unknown>>();
  type Input = {
    Key?: { pk: string; sk: string };
    TransactItems?: [{ Put: { Item: { pk: string; sk: string } } }, { Update: { Key: { pk: string; sk: string }; ExpressionAttributeValues: Record<string, number> } }?];
    ExpressionAttributeValues?: Record<string, unknown>;
    ConditionExpression?: string;
  };
  t.mock.method(DynamoDBDocumentClient.prototype, "send", async ({ input }: { input: Input }) => {
    if (input.TransactItems) {
      const [put, update] = input.TransactItems;
      const item = put.Put.Item;
      assert.ok(!saved.has(String(item.pk) + "#" + item.sk));
      saved.set(String(item.pk) + "#" + item.sk, item as unknown as Record<string, unknown>);
      if (update) {
        const mode = update.Update.Key.sk;
        const drawMode = states.get(mode) ?? {};
        drawMode.sequence = update.Update.ExpressionAttributeValues[":next"];
        states.set(mode, drawMode);
      }
      return {};
    }
    const values = input.ExpressionAttributeValues;
    if (input.Key?.pk === "RAFFLE_DRAW") {
      const state = states.get(input.Key.sk) ?? {};
      if (values?.[":now"]) state.closedAt = values[":now"];
      if (values?.[":winner"]) {
        assert.match(input.ConditionExpression!, /attribute_not_exists\(winner\)/);
        state.winner = values[":winner"];
      }
      states.set(input.Key.sk, state);
      return { Item: state };
    }
    if (input.Key) return { Item: saved.get(String(input.Key.pk) + "#" + input.Key.sk) };
    const pk = String(values?.[":pk"] ?? "");
    return { Items: Array.from(saved.values()).filter(item => item.pk === pk) };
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
      assert.equal(id, "NJE-27-" + String(issued.size + 1).padStart(6, "0"));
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
  const liveInline = await issueInlineTickets({ ...intent, id: "pi_live", livemode: true });
  assert.equal(liveInline?.length, 4);
  const inline = await issueInlineTickets(intent);
  assert.equal(inline?.length, 4);
  assert.equal(saved.get("RAFFLE#TEST#" + intent.id)?.playerId, "p1");
  assert.equal(saved.get("RAFFLE#TEST#" + intent.id)?.playerName, "Test Player");
  assert.deepEqual(await issueInlineTickets(intent), inline);
  assert.deepEqual(await issueInlineTickets({ ...intent, id: "pi_live", livemode: true }), liveInline);
  inline?.forEach(ticket => issued.add(ticket));
  liveInline?.forEach(ticket => issued.add(ticket));
  assert.equal(saved.size, 9);
  await runDraw();
  assert.ok(!(states.get("TEST") ?? {}).winner);
  await closeDraw();
  t.mock.method(Date, "now", () => new Date("2027-08-02T00:00:00.000Z").getTime());
  const late = await issueTickets({
    id: "cs_test_late", metadata: { paymentKind: "raffle-preview", tickets: "1" },
    livemode: false, currency: "cad", amount_total: 1000, payment_status: "paid",
    customer_details: { email: "late@example.org" },
  } as unknown as Stripe.Checkout.Session);
  assert.deepEqual(late, []);
  await runDraw();
  const winner = (states.get("TEST") ?? {})["winner"] as unknown as { ticket: string; entries: number };
  assert.equal(winner.entries, 32);
  assert.ok(issued.has(winner.ticket));
  await runDraw();
  assert.equal((states.get("TEST") ?? {}).winner, winner);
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
