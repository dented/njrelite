"use client";

import { ticketPrice, validCount } from "@/lib/raffle-pricing";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export function Pot({ cents, active }: { cents: number | null; active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => {
      if (!document.hidden) router.refresh();
    }, 30000);
    return () => clearInterval(timer);
  }, [active, router]);
  const money = (divisor: number) => cents === null ? "Unavailable" :
    (cents / divisor).toLocaleString("en-CA", { style: "currency", currency: "CAD" });
  return <div className="glass p-4 mb-4 d-flex flex-wrap gap-4 align-items-center text-white" aria-live="polite">
    <div><div className="small text-uppercase fw-bold">{active ? "Test pot" : "Current pot"}</div>
      <strong className={cents === null ? "fs-5" : "display-4"}>{money(100)}</strong></div>
    <div className="border-start ps-4"><div className="small text-uppercase fw-bold">Winner’s half</div>
      <strong className="fs-2">{money(200)}</strong></div>
  </div>;
}

export default function TicketPicker({ checkout, active, local }: {
  checkout: (data: FormData) => Promise<void>;
  active: boolean;
  local: boolean;
}) {
  const [preset, setPreset] = useState<number | null>(3);
  const [custom, setCustom] = useState("");
  const [review, setReview] = useState(false);
  const count = preset ?? Number(custom);
  const valid = validCount(count);
  const amount = valid ? "$" + (ticketPrice(count) / 100).toLocaleString("en-CA") + " CAD" : "—";
  return <form action={checkout} onChange={() => setReview(false)} onSubmit={event => {
    if (!active) { event.preventDefault(); setReview(true); }
  }}>
    <p className="text-secondary">$10 each · $25 for every 3 tickets</p>
    <fieldset className="mb-3">
      <legend className="visually-hidden">Ticket quantity</legend>
      <div className="row g-2">
        {[1, 3, 6, 12].map(n => (
          <div className="col-6 col-sm-3" key={n}>
            <input className="btn-check" type="radio" name="quantity" id={"bundle-" + n}
              value={n} checked={preset === n} onChange={() => setPreset(n)} />
            <label htmlFor={"bundle-" + n} className="btn btn-outline-danger w-100 px-1 py-2 rounded-3">
              <span className="d-block small fw-semibold">{n} ticket{n !== 1 && "s"}</span>
              <strong className="fs-4">${ticketPrice(n) / 100}</strong>
            </label>
          </div>
        ))}
      </div>
      <label className="d-flex align-items-center gap-2 mt-3 fw-semibold">
        <input type="radio" name="quantity" value="custom" checked={preset === null}
          style={{ accentColor: "#be0015" }} onChange={() => setPreset(null)} />
        Custom quantity
      </label>
      {preset === null && <input className="form-control mt-2" type="number" inputMode="numeric"
        min={1} max={10000} required autoFocus aria-label="Number of tickets" placeholder="Enter ticket count"
        value={custom} onChange={event => setCustom(event.target.value)} />}
    </fieldset>
    <input type="hidden" name="tickets" value={valid ? count : ""} />
    <label className="w-100 mb-2 fw-semibold">Full name
      <input className="form-control" name="name" autoComplete="name" required maxLength={120} pattern=".*\S.*" />
    </label>
    <label className="w-100 mb-2 fw-semibold">Email
      <input className="form-control" type="email" name="email" autoComplete="email" required maxLength={254} />
    </label>
    <label className="w-100 mb-2 fw-semibold">Phone
      <input className="form-control" type="tel" name="phone" autoComplete="tel" required maxLength={30}
        onInput={event => {
          const field = event.currentTarget;
          const digits = field.value.replace(/\D/g, "").length;
          field.setCustomValidity(/^[+0-9 ().-]+$/.test(field.value) && digits >= 7 && digits <= 15
            ? "" : "Enter a phone number with 7 to 15 digits.");
        }} />
    </label>
    <div className="d-flex justify-content-between my-3 fw-bold fs-5">
      <span>Amount</span><output>{amount}</output>
    </div>
    <button disabled={!valid || (!active && !local)} className="btn btn-njr btn-njr-primary w-100 py-3">
      {valid ? `Buy ${count} ticket${count === 1 ? "" : "s"} · ${amount}` : "Enter a ticket quantity"}
    </button>
    <div className="text-secondary text-center mt-3 small">Checkout with <strong>Stripe</strong> · {active ? "Test mode" : "Sales not yet open"}</div>
    {review && <div role="status" className="alert alert-light border mt-3 mb-0">
      <strong>Order preview · {amount}</strong><br />
      Stripe test credentials aren’t connected. No payment was taken or tickets issued.
    </div>}
  </form>;
}
