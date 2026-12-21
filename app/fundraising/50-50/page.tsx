import TicketPicker, { Pot } from "./TicketPicker";
import Link from "next/link";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ticketPrice, validCount } from "@/lib/raffle-pricing";
import { drawState, potTotal, issueTickets, previewOrigin } from "@/lib/raffle";
import { createCheckout, retrieveCheckout } from "@/lib/raffle-checkout";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "50/50 Draw | Niagara Jr Elite",
  description: "Support Niagara Jr Elite hockey. One ticket for $10 or three for $25 CAD.",
  referrer: "no-referrer" as const,
};
const path = "/fundraising/50-50";

async function checkout(data: FormData) {
  "use server";
  const origin = previewOrigin();
  const result = z.object({
    name: z.string().trim().min(1).max(120),
    email: z.string().trim().email().max(254),
    phone: z.string().trim().max(30).regex(/^[+0-9 ().-]+$/).refine(value => {
      const digits = value.replace(/[^0-9]/g, "").length;
      return digits >= 7 && digits <= 15;
    }),
    tickets: z.coerce.number().refine(validCount),
  }).safeParse(Object.fromEntries(data));
  if (!origin || !result.success || (await drawState()).closedAt) redirect(path + "?error=1");
  const { name, email, phone, tickets } = result.data;
  const metadata = { paymentKind: "raffle-preview", tickets: String(tickets), name, phone };

  let url;
  try {
    const session = await createCheckout({
      mode: "payment",
      payment_method_types: ["card"],
      customer_email: email,
      metadata,
      payment_intent_data: { metadata, receipt_email: email },
      line_items: [{
        quantity: 1,
        price_data: {
          currency: "cad",
          unit_amount: ticketPrice(tickets),
          product_data: { name: `Niagara Jr Elite 50/50 · ${tickets} test ticket(s)` },
        },
      }],
      success_url: origin + path + "?session_id={CHECKOUT_SESSION_ID}",
      cancel_url: origin + path + "?cancelled=1",
    });
    url = session.url;
  } catch {
    console.error("Unable to start 50/50 test checkout");
  }
  redirect(url || path + "?error=1");
}

async function confirm(id: string) {
  if (!/^cs_test_[a-zA-Z0-9]+$/.test(id)) return;
  try {
    return await issueTickets(await retrieveCheckout(id));
  } catch {
    console.error("Unable to confirm 50/50 test checkout");
  }
}

export default async function Draw({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const preview = Boolean(previewOrigin());
  const id = preview && typeof query.session_id === "string" ? query.session_id : "";
  const tickets = id ? await confirm(id) : undefined;
  const closed = preview && (await drawState()).closedAt;
  const total = preview ? await potTotal() : 0;
  return (
    <main id="main">
      <section className="parallax bg-arena hero fundraising-hero">
        <div className="parallax-layer grid" aria-hidden="true" />
        <div className="container position-relative py-5">
          <div className="row align-items-center g-5">
            <div className="col-lg-6">
              <Link href="/fundraising" className="text-white">← All fundraisers</Link>
              <h1 className="display-1 text-white mt-4">50/50 Draw</h1>
              <Pot cents={total} active={preview} />
              <p className="lead">Half the pot goes to one lucky winner. The other half helps Niagara Jr Elite players cover ice time, equipment and travel.</p>
              <p className="text-white">Draw date, eligibility and official rules will be posted before sales open.</p>
            </div>
            <div className="col-lg-6">
              <div className="bg-white text-dark rounded-4 p-4 p-md-5 shadow">
                <p className="fundraising-section-label">{preview ? "Test mode · No real entries" : "Niagara Jr Elite · 50/50"}</p>
                {tickets?.length ? <>
                  <h2>Your test tickets</h2>
                  <ul>{tickets.map(ticket => <li key={ticket}><code>{ticket}</code></li>)}</ul>
                  <Link href={path}>Back to the draw</Link>
                </> : tickets ? (
                  <p>Payment received after sales closed. No entries issued. Please contact the organizer for review.</p>
                ) : closed ? <h2>Ticket sales are closed</h2> : id ? (
                  <p role="alert">We couldn't confirm this order. Refresh to check again before retrying payment.</p>
                ) : <>
                  <h2>Choose your tickets</h2>
                  {query.cancelled && <p role="status">Checkout cancelled. No tickets issued.</p>}
                  {query.error && <p role="alert">Checkout is unavailable. Please try again later.</p>}
                  <TicketPicker checkout={checkout} active={preview} local={process.env.NODE_ENV === "development"} />
                </>}
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
