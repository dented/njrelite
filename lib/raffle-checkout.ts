import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type Stripe from "stripe";
import { getStripe } from "./stripe";
import { useRaffleCli } from "./raffle";

const run = promisify(execFile);

// Local development only. Keep CLI credentials in Stripe's own credential store.
async function sandboxSession(args: string[]): Promise<Stripe.Checkout.Session> {
  const { stdout: identity } = await run("stripe", ["whoami", "--format", "json"]);
  const account = JSON.parse(identity);
  if (account.account_id !== process.env.RAFFLE_CLI_ACCOUNT || account.mode !== "test") {
    throw new Error("Wrong Stripe sandbox");
  }
  const { stdout } = await run("stripe", args, { timeout: 20000 });
  const session = JSON.parse(stdout);
  if (session.livemode !== false || !session.id?.startsWith("cs_test_")) {
    throw new Error("Expected a Stripe test session");
  }
  return session;
}

function fields(value: unknown, key = ""): string[] {
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([name, child]) =>
      fields(child, key ? key + "[" + name + "]" : name));
  }
  return ["-d", key + "=" + String(value)];
}

export function createCheckout(params: Stripe.Checkout.SessionCreateParams) {
  return useRaffleCli()
    ? sandboxSession(["post", "/v1/checkout/sessions", ...fields(params)])
    : getStripe().checkout.sessions.create(params);
}

export function retrieveCheckout(id: string) {
  return useRaffleCli()
    ? sandboxSession(["get", "/v1/checkout/sessions/" + id])
    : getStripe().checkout.sessions.retrieve(id);
}
