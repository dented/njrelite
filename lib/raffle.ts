import type Stripe from "stripe";
import { GetCommand, TransactWriteCommand, UpdateCommand, QueryCommand, type QueryCommandInput } from "@aws-sdk/lib-dynamodb";
import { getContentTableName, getDynamoDocClient } from "@/lib/dynamodb";
import { randomUUID } from "node:crypto";

import { ticketPrice, validCount } from "./raffle-pricing";

const raffleSalesEndAt = new Date("2027-08-01T03:59:59.999Z");

type RaffleMode = "LIVE" | "TEST";

function modeFromLive(live: boolean): RaffleMode {
  return live ? "LIVE" : "TEST";
}

function currentMode(): RaffleMode {
  return process.env.STRIPE_SECRET_KEY?.startsWith("sk_live_") ? "LIVE" : "TEST";
}

function ordersPk(mode: RaffleMode) {
  return "RAFFLE#" + mode;
}

function drawKey(mode: RaffleMode) {
  return { pk: "RAFFLE_DRAW", sk: mode };
}

export function raffleSalesEndIso() {
  return raffleSalesEndAt.toISOString();
}

export function raffleSalesClosed() {
  return Date.now() >= raffleSalesEndAt.getTime();
}

export function useRaffleCli() {
  const origin = process.env.RAFFLE_TEST_ORIGIN;
  const localhostOrigin = !!origin && (() => {
    try {
      return new URL(origin).hostname === "localhost";
    } catch {
      return false;
    }
  })();
  return (process.env.NODE_ENV === "development" || localhostOrigin) &&
    !!process.env.RAFFLE_CLI_ACCOUNT && !process.env.STRIPE_SECRET_KEY;
}

export function previewOrigin() {
  const local = process.env.NODE_ENV === "development";
  const origin = process.env.RAFFLE_TEST_ORIGIN || (local ? "http://localhost:" + (process.env.PORT || "3000") : undefined);
  if (!origin || (!useRaffleCli() && !process.env.STRIPE_SECRET_KEY?.startsWith("sk_test_")) ||
      (!local && !process.env.STRIPE_WEBHOOK_SECRET)) return;
  const url = new URL(origin);
  if (url.protocol === "https:" || url.hostname === "localhost") return url.origin;
}

// Both the signed webhook and the return page can arrive first.
export async function issueTickets(session: Stripe.Checkout.Session) {
  if (session.metadata?.paymentKind !== "raffle-preview") return;
  return recordOrder(session.id, session.livemode, session.payment_status === "paid", session.currency,
    session.amount_total, session.metadata, session.customer_details?.email, session.payment_intent);
}

export function issueInlineTickets(intent: Stripe.PaymentIntent) {
  if (intent.metadata.paymentKind !== "raffle-inline") return;
  return recordOrder(intent.id, intent.livemode, intent.status === "succeeded", intent.currency,
    intent.amount_received || intent.amount, intent.metadata, intent.receipt_email, intent.id);
}

export async function issueManualTickets(input: {
  tickets: number;
  email: string;
  name?: string;
  phone?: string;
  playerName?: string;
  playerId?: string;
  reference?: string;
}) {
  if (!validCount(input.tickets)) throw new Error("Invalid ticket count");
  const email = input.email.trim();
  if (!email) throw new Error("Email is required");
  const mode = currentMode();
  const state = await drawState(mode);
  if (state.winner) throw new Error("Draw already completed");
  const reference = input.reference?.trim();
  const orderId = reference ? `manual:${reference}` : `manual:${randomUUID()}`;
  const client = getDynamoDocClient();
  const TableName = getContentTableName();
  const Key = { pk: ordersPk(mode), sk: orderId };
  for (let attempt = 0; attempt < 6; attempt++) {
    const existing = await client.send(new GetCommand({ TableName, Key, ConsistentRead: true }));
    if (existing.Item) {
      const order = existing.Item as Order;
      return { orderId, tickets: order.tickets, created: false };
    }
    const latest = await drawState(mode);
    if (latest.winner) throw new Error("Draw already completed");
    const tickets = Array.from({ length: input.tickets }, (_, i) =>
      "NJE-27-" + String(latest.sequence + i + 1).padStart(6, "0"));
    const order: Order = {
      ...Key,
      tickets,
      email,
      name: input.name,
      phone: input.phone,
      playerId: input.playerId,
      playerName: input.playerName,
      amountCents: ticketPrice(input.tickets),
      requested: input.tickets,
      paymentIntent: reference,
      created: Math.floor(Date.now() / 1000),
    };
    try {
      await client.send(new TransactWriteCommand({ TransactItems: [
        { Update: {
          TableName,
          Key,
          UpdateExpression: "SET tickets = :tickets, email = :email, #name = :name, phone = :phone, " +
            "playerId = :playerId, playerName = :playerName, amountCents = :amountCents, " +
            "requested = :requested, paymentIntent = :paymentIntent, created = :created",
          ConditionExpression: "attribute_not_exists(#pk)",
          ExpressionAttributeNames: { "#pk": "pk", "#name": "name" },
          ExpressionAttributeValues: {
            ":tickets": order.tickets,
            ":email": order.email,
            ":name": order.name,
            ":phone": order.phone,
            ":playerId": order.playerId,
            ":playerName": order.playerName,
            ":amountCents": order.amountCents,
            ":requested": order.requested,
            ":paymentIntent": order.paymentIntent,
            ":created": order.created,
          },
        } },
        { Update: {
          TableName,
          Key: drawKey(mode),
          UpdateExpression: "SET #seq = :next",
          ConditionExpression: "attribute_not_exists(#seq) OR #seq = :prev",
          ExpressionAttributeNames: { "#seq": "sequence" },
          ExpressionAttributeValues: { ":prev": latest.sequence, ":next": latest.sequence + input.tickets },
        } },
      ] }));
      return { orderId, tickets, created: true };
    } catch (error) {
      if (!(error instanceof Error && error.name === "TransactionCanceledException") || attempt === 5) throw error;
      await new Promise(resolve => setTimeout(resolve, 20 * 2 ** attempt));
    }
  }
  throw new Error("Unable to issue manual tickets");
}

async function recordOrder(id: string, live: boolean, paid: boolean, currency: string | null,
  amount: number | null, metadata: Stripe.Metadata, email: string | null | undefined,
  paymentIntent: Stripe.Checkout.Session["payment_intent"]) {
  const count = Number(metadata.tickets);
  if (!paid || currency !== "cad" || !validCount(count) || amount !== ticketPrice(count) || !email) return;
  const client = getDynamoDocClient();
  const TableName = getContentTableName();
  const mode = modeFromLive(live);
  const Key = { pk: ordersPk(mode), sk: id };
  // Compare-and-swap the sequence and order together. A retry never burns numbers.
  for (let attempt = 0; attempt < 6; attempt++) {
    const existing = await client.send(new GetCommand({ TableName, Key, ConsistentRead: true }));
    if (existing.Item) return (existing.Item as Order).tickets;
    const closed = raffleSalesClosed();
    const state = await drawState(mode);
    const tickets = closed ? [] : Array.from({ length: count }, (_, i) =>
      "NJE-27-" + String(state.sequence + i + 1).padStart(6, "0"));
    const order = { ...Key, tickets, email,
      name: metadata.name, phone: metadata.phone, requested: count,
      playerId: metadata.playerId, playerName: metadata.playerName,
      amountCents: amount, paymentIntent, created: Math.floor(Date.now() / 1000) };
    try {
      await client.send(new TransactWriteCommand({ TransactItems: [
        { Update: {
          TableName,
          Key,
          UpdateExpression: "SET tickets = :tickets, email = :email, #name = :name, phone = :phone, " +
            "playerId = :playerId, playerName = :playerName, amountCents = :amountCents, " +
            "requested = :requested, paymentIntent = :paymentIntent, created = :created",
          ConditionExpression: "attribute_not_exists(#pk)",
          ExpressionAttributeNames: { "#pk": "pk", "#name": "name" },
          ExpressionAttributeValues: {
            ":tickets": order.tickets,
            ":email": order.email,
            ":name": order.name,
            ":phone": order.phone,
            ":playerId": order.playerId,
            ":playerName": order.playerName,
            ":amountCents": order.amountCents,
            ":requested": order.requested,
            ":paymentIntent": order.paymentIntent,
            ":created": order.created,
          },
        } },
        ...(closed ? [] : [{ Update: {
          TableName, Key: drawKey(mode),
          UpdateExpression: "SET #seq = :next",
          ConditionExpression: "attribute_not_exists(#seq) OR #seq = :prev",
          ExpressionAttributeNames: { "#seq": "sequence" },
          ExpressionAttributeValues: { ":prev": state.sequence, ":next": state.sequence + count },
        } }]),
      ] }));
      return tickets;
    } catch (error) {
      if (!(error instanceof Error && error.name === "TransactionCanceledException") || attempt === 5) throw error;
      await new Promise(resolve => setTimeout(resolve, 20 * 2 ** attempt));
    }
  }
}

type Order = {
  pk: string; sk: string; tickets: string[]; email: string; phone?: string; name?: string;
  playerId?: string; playerName?: string;
  amountCents: number; requested?: number; paymentIntent?: string | null; created?: number;
};
type DrawState = {
  sequence: number; closedAt?: string;
  winner?: { ticket: string; orderId: string; drawnAt: string; entries: number; pot: number };
};

export async function drawState(mode: RaffleMode = currentMode()): Promise<DrawState> {
  const { Item } = await getDynamoDocClient().send(new GetCommand({
    TableName: getContentTableName(), Key: drawKey(mode), ConsistentRead: true,
  }));
  return { sequence: 0, ...Item };
}

export async function orders(mode: RaffleMode = currentMode()): Promise<Order[]> {
  const client = getDynamoDocClient();
  const query: QueryCommandInput = {
    TableName: getContentTableName(),
    KeyConditionExpression: "pk = :pk",
    ExpressionAttributeValues: { ":pk": ordersPk(mode) },
    ConsistentRead: true,
  };
  const result: Order[] = [];
  do {
    const page = await client.send(new QueryCommand(query));
    for (const item of page.Items ?? []) result.push(item as Order);
    query.ExclusiveStartKey = page.LastEvaluatedKey;
  } while (query.ExclusiveStartKey);
  return result;
}

export function summarize(rows: Order[]) {
  let pot = 0, entries = 0;
  for (const row of rows) {
    if (!row.tickets.length) continue;
    pot += row.amountCents;
    entries += row.tickets.length;
  }
  return { pot, entries };
}

export async function potTotal() {
  try {
    return summarize(await orders(currentMode())).pot;
  } catch {
    console.error("Unable to load the 50/50 pot");
    return null;
  }
}

export async function closeDraw() {
  const mode = currentMode();
  await getDynamoDocClient().send(new UpdateCommand({
    TableName: getContentTableName(), Key: drawKey(mode),
    UpdateExpression: "SET closedAt = :now",
    ConditionExpression: "attribute_not_exists(closedAt)",
    ExpressionAttributeValues: { ":now": new Date().toISOString() },
  }));
}

export async function runDraw() {
  const mode = currentMode();
  const state = await drawState(mode);
  if (!raffleSalesClosed() || state.winner) return;
  const rows = await orders(mode);
  const { pot, entries } = summarize(rows);
  if (!entries) return;
  const { randomInt } = await import("node:crypto");
  let index = randomInt(entries);
  for (const row of rows) {
    if (index < row.tickets.length) {
      const winner = { ticket: row.tickets[index], orderId: row.sk,
        drawnAt: new Date().toISOString(), entries, pot };
      await getDynamoDocClient().send(new UpdateCommand({
        TableName: getContentTableName(), Key: drawKey(mode),
        UpdateExpression: "SET winner = :winner",
        ConditionExpression: "attribute_not_exists(winner)",
        ExpressionAttributeValues: { ":winner": winner },
      }));
      return;
    }
    index -= row.tickets.length;
  }
}
