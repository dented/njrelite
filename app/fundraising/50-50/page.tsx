import TicketPicker, { ConfirmationPolling, Pot } from "./TicketPicker";
import Link from "next/link";

import { z } from "zod";
import { ticketPrice, validCount } from "@/lib/raffle-pricing";
import { potTotal, issueInlineTickets, raffleSalesClosed, raffleSalesEndIso } from "@/lib/raffle";
import { createIntent, retrieveIntent } from "@/lib/raffle-checkout";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "50/50 Draw | Niagara Jr Elite",
  description: "Support Niagara Jr Elite hockey. One ticket for $10 or three for $25 CAD.",
  referrer: "no-referrer" as const,
};
const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const path = "/fundraising/50-50";
const checkoutEnabled = key?.startsWith("pk_") ?? false;

async function checkout(data: FormData) {
  "use server";
  const result = z.object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().email().max(254),
    phone: z.string().trim().max(30).regex(/^[+0-9 ().-]+$/).refine(value => {
      const digits = value.replace(/[^0-9]/g, "").length;
      return digits >= 7 && digits <= 15;
    }),
    playerName: z.string().trim().max(120).optional(),
    tickets: z.coerce.number().refine(validCount),
  }).safeParse(Object.fromEntries(data));
  if (!checkoutEnabled || !result.success || raffleSalesClosed()) return null;
  const { name, email, phone, tickets, playerName } = result.data;
  const intent = await createIntent({
    amount: ticketPrice(tickets), currency: "cad", payment_method_types: ["card"],
    receipt_email: email, description: `Niagara Jr Elite 50/50 · ${tickets} tickets`,
    metadata: { paymentKind: "raffle-inline", tickets: String(tickets), name, phone,
      ...(playerName ? { playerName } : {}),
    },
  });
  return intent.client_secret;
}

async function confirm(id: string) {
  if (!/^pi_[a-zA-Z0-9]+$/.test(id)) return;
  try {
    const intent = await retrieveIntent(id);
    const tickets = await issueInlineTickets(intent);
    if (tickets) return { tickets };
    if (intent.status !== "succeeded") return { pending: true };
  } catch {
    console.error("Unable to confirm 50/50 payment");
  }
  return { unresolved: true };
}

export default async function Draw({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const id = checkoutEnabled && typeof query.payment_intent === "string" ? query.payment_intent : "";
  const confirmation = id ? await confirm(id) : undefined;
  const closed = checkoutEnabled && raffleSalesClosed();
  const salesEndIso = raffleSalesEndIso();
  const total = checkoutEnabled ? await potTotal() : 0;
  return (
    <main id="main">
      <section className="parallax bg-arena hero fundraising-hero">
        <div className="parallax-layer grid" aria-hidden="true" />
        <div className="container position-relative py-5">
          <div className="row align-items-center g-5">
            <div className="col-lg-6">
              <Link href="/fundraising" className="text-white">← All fundraisers</Link>
              <h1 className="display-1 text-white mt-4">50/50 Draw</h1>
              <Pot cents={total} />
              <p className="lead">Half the pot goes to one lucky winner. The other half helps Niagara Jr Elite players cover ice time, equipment and travel.</p>
              <p className="text-white">Ticket sales end on July 31, 2027 at 11:59 PM ET.</p>
            </div>
            <div className="col-lg-6">
              <div className="bg-white text-dark rounded-4 p-4 p-md-5 shadow">
                <p className="fundraising-section-label">Niagara Jr Elite · 50/50</p>
                {confirmation?.tickets?.length ? <>
                  <h2>Your tickets</h2>
                  <ul>{confirmation.tickets.map(ticket => <li key={ticket}><code>{ticket}</code></li>)}</ul>
                  <Link href={path}>Back to the draw</Link>
                </> : confirmation && !confirmation.tickets?.length && !confirmation.pending && !confirmation.unresolved ? (
                  <p>Payment received after sales closed. No entries issued. Please contact the organizer for review.</p>
                ) : closed ? <h2>Ticket sales are closed</h2> : id ? (
                  <>
                    <ConfirmationPolling />
                    {confirmation?.pending ? (
                      <p role="status">Your payment is processing. We’re finalizing your ticket codes now. This page will update automatically.</p>
                    ) : (
                      <p role="alert">Stripe shows this payment as complete, but we couldn’t load your ticket codes yet. We’re still checking automatically. Please don’t retry payment.</p>
                    )}
                  </>
                ) : <>
                  <p className="small text-muted">Sales close automatically at <time dateTime={salesEndIso}>July 31, 2027 at 11:59 PM ET</time>.</p>
                  <TicketPicker checkout={checkout} active={checkoutEnabled} />
                </>}
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
