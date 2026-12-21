import { appendFileSync } from "node:fs";

// Amplify build variables must be persisted for Next.js server/runtime code.
// Never print secrets.
const required = [
  "STRIPE_SECRET_KEY",
  "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY",
  "ADMIN_BASIC_AUTH_USER",
  "ADMIN_BASIC_AUTH_PASS",
];

const keys = [
  ...required,
  "STRIPE_WEBHOOK_SECRET",
  "RAFFLE_TEST_ORIGIN",
  "DYNAMODB_TABLE_NAME",
  "REGION",
  "AWS_REGION",
  "S3_BUCKET_NAME",
  "AWS_S3_BUCKET_NAME",
  "CLOUDFRONT_URL",
];
const missing = required.filter((key) => !process.env[key]?.trim());
if (missing.length) {
  throw new Error(`Missing Amplify environment variables: ${missing.join(", ")}`);
}

const lines = keys.flatMap((key) => {
  const value = process.env[key]?.trim();
  if (!value) return [];
  if (/[\r\n#'"`]/.test(value)) {
    throw new Error(`Invalid ${key}: enter the Stripe key without quotes or line breaks.`);
  }
  return [`${key}=${value}`];
});

appendFileSync(".env.production", `\n${lines.join("\n")}\n`, { mode: 0o600 });
console.log("Prepared runtime environment variables for Next.js.");
