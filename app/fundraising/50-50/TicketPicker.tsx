"use client";

import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { ticketPrice, validCount } from "@/lib/raffle-pricing";
import { useEffect, useMemo, useState } from "react";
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

const key = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise = key?.startsWith("pk_test_") ? loadStripe(key) : null;

function Payment({ amount, back }: { amount: string; back: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready) return;
    const timer = setTimeout(() => setError("Stripe is taking longer than expected. If the form stays blank, open this page in a regular browser or check your content blocker."), 20000);
    return () => clearTimeout(timer);
  }, [ready]);
  const [error, setError] = useState("");
  return <form onSubmit={async event => {
    event.preventDefault();
    if (!stripe || !elements || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await stripe.confirmPayment({
        elements, redirect: "if_required",
        confirmParams: { return_url: window.location.origin + window.location.pathname },
      });
      if (result.paymentIntent) {
        window.location.replace("?payment_intent=" + encodeURIComponent(result.paymentIntent.id));
        return;
      }
      setError(result.error.message || "Please check your payment details.");
    } catch {
      setError("Payment status unknown. Check your receipt before retrying.");
    }
    setBusy(false);
  }}>
    <div className="d-flex align-items-center justify-content-between mb-3">
      <h2 className="h4 mb-0">Payment details</h2>
      <button type="button" className="btn btn-outline-dark btn-sm" disabled={busy} onClick={back}>Edit order</button>
    </div>
    <PaymentElement onReady={() => { setReady(true); setError(""); }} onLoadError={() => setError("Stripe could not load. Please reload the page.")} />
    {error && <p role="alert" className="text-danger mt-3">{error}</p>}
    <button className="btn btn-njr btn-njr-primary w-100 mt-3" disabled={!stripe || !ready || busy}>
      {busy ? "Processing…" : "Pay " + amount}
    </button>
  </form>;
}

export default function TicketPicker({ checkout, active, players }: {
  players: { id: string; name: string; position: string }[];
  checkout: (data: FormData) => Promise<string | null>;
  active: boolean;
}) {
  const [playerId, setPlayerId] = useState("");
  const [playerQuery, setPlayerQuery] = useState("");
  const [showPlayerSuggestions, setShowPlayerSuggestions] = useState(false);
  const supported = players.find(player => player.id === playerId);
  const playerOptions = useMemo(() => players.map((player) => ({ id: player.id, label: player.name })), [players]);
  const filteredPlayerOptions = useMemo(() => {
    const query = playerQuery.trim().toLowerCase();
    if (!query) return playerOptions;
    return playerOptions.filter((option) => option.label.toLowerCase().includes(query));
  }, [playerOptions, playerQuery]);
  const [preset, setPreset] = useState<number | null>(3);
  const [custom, setCustom] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function onPlayerInputChange(value: string) {
    setPlayerQuery(value);
    const query = value.trim().toLowerCase();
    const exact = playerOptions.find((option) => option.label.toLowerCase() === query);
    setPlayerId(exact?.id ?? "");
  }

  function choosePlayer(playerOption: { id: string; label: string }) {
    setPlayerId(playerOption.id);
    setPlayerQuery(playerOption.label);
    setShowPlayerSuggestions(false);
  }
  const count = preset ?? Number(custom);
  const valid = validCount(count);
  const amount = valid ? "$" + (ticketPrice(count) / 100).toLocaleString("en-CA") + " CAD" : "—";
  return <>
    <form hidden={!!secret} onSubmit={async event => {
      event.preventDefault();
      if (busy || !active || !valid) return;
      setBusy(true);
      setError("");
      try {
        const value = await checkout(new FormData(event.currentTarget));
        if (value) setSecret(value);
        else setError("Check your details and make sure sales are still open.");
      } catch {
        setError("Unable to start payment. Please try again.");
      } finally {
        setBusy(false);
      }
    }}>
    <fieldset disabled={busy}>
    <h2>Choose your tickets</h2>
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
    <label className="w-100 mb-2 fw-semibold">Player last name to support (optional)
      <div className="position-relative">
        <input
          className="form-control"
          value={playerQuery}
          onChange={event => onPlayerInputChange(event.target.value)}
          onFocus={() => setShowPlayerSuggestions(true)}
          onBlur={() => setTimeout(() => setShowPlayerSuggestions(false), 120)}
          placeholder="Type first or last name"
          autoComplete="off"
        />
        {showPlayerSuggestions && filteredPlayerOptions.length > 0 && (
          <ul className="list-group position-absolute w-100 shadow-sm" style={{ zIndex: 20, maxHeight: 220, overflowY: "auto" }}>
            <li className="list-group-item list-group-item-action" onMouseDown={() => { setPlayerId(""); setPlayerQuery(""); setShowPlayerSuggestions(false); }}>
              Entire team
            </li>
            {filteredPlayerOptions.map((option) => (
              <li key={option.id} className="list-group-item list-group-item-action" onMouseDown={() => choosePlayer(option)}>
                {option.label}
              </li>
            ))}
          </ul>
        )}
      </div>
      <input type="hidden" name="playerId" value={playerId} />
    </label>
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
    {error && <p role="alert" className="text-danger">{error}</p>}
    <button disabled={!valid || !active} className="btn btn-njr btn-njr-primary w-100 py-3">
      {busy ? "Loading payment…" : "Continue to payment"}
    </button>
    </fieldset>
    {!active && <p>Sales not yet open</p>}
    </form>
    {secret && <Elements stripe={stripePromise} options={{ clientSecret: secret }}>
      <p>{count} {count === 1 ? "ticket" : "tickets"} · {amount}</p>
      <p>Supporting: <strong>{supported?.name ?? "Entire team"}</strong></p>
      <Payment amount={amount} back={() => setSecret(null)} />
    </Elements>}
  </>;
}
