import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type Stripe from "stripe";
import { getStripe } from "./stripe";
import { useRaffleCli } from "./raffle";

const run = promisify(execFile);

// Local development only. Keep CLI credentials in Stripe's own credential store.
async function sandboxIntent(args: string[]): Promise<Stripe.PaymentIntent> {
  const { stdout: identity } = await run("stripe", ["whoami", "--format", "json"]);
  const account = JSON.parse(identity);
  if (account.account_id !== process.env.RAFFLE_CLI_ACCOUNT || account.mode !== "test") {
    throw new Error("Wrong Stripe sandbox");
  }
  const { stdout } = await run("stripe", args, { timeout: 20000 });
  const intent = JSON.parse(stdout);
  if (intent.livemode !== false || !intent.id?.startsWith("pi_")) {
    throw new Error("Expected a Stripe test intent");
  }
  return intent;
}

function fields(value: unknown, key = ""): string[] {
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([name, child]) =>
      fields(child, key ? key + "[" + name + "]" : name));
  }
  return ["-d", key + "=" + String(value)];
}

export function createIntent(params: Stripe.PaymentIntentCreateParams) {
  return useRaffleCli()
    ? sandboxIntent(["post", "/v1/payment_intents", ...fields(params)])
    : getStripe().paymentIntents.create(params);
}

export function retrieveIntent(id: string) {
  return useRaffleCli()
    ? sandboxIntent(["get", "/v1/payment_intents/" + id])
    : getStripe().paymentIntents.retrieve(id);
}
