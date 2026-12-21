"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import type { Player } from "@/lib/players";
import { formatCurrency } from "@/lib/currency";
import { calculateDonationTotal } from "@/lib/donation-fees";

type DonateFormProps = { players: Player[]; playerId?: string; raisedAmount?: number; goalAmount?: number };
const sponsorTypes = ["Team", "Player"] as const;
type SponsorType = (typeof sponsorTypes)[number];
const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
const stripePromise = publishableKey ? loadStripe(publishableKey) : null;

function StripePaymentForm({ amount, onBack }: { amount: number; onBack: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [isPaying, setIsPaying] = useState(false);
  const [error, setError] = useState("");

  async function onPay(event: FormEvent) {
    event.preventDefault();
    if (!stripe || !elements) return;
    setIsPaying(true);
    setError("");

    const submitResult = await elements.submit();
    if (submitResult.error) {
      setError(submitResult.error.message ?? "Please check your payment details.");
      setIsPaying(false);
      return;
    }

    const result = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: `${window.location.origin}/donate/success` },
      redirect: "if_required",
    });

    if (result.error) {
      setError(result.error.message ?? "The payment could not be completed.");
      setIsPaying(false);
      return;
    }
    if (result.paymentIntent) {
      window.location.assign(`/donate/success?payment_intent=${encodeURIComponent(result.paymentIntent.id)}`);
    }
  }

  return (
    <form onSubmit={onPay}>
      <div className="d-flex justify-content-between align-items-center mb-4">
        <div><div className="small text-muted">Total charged (including processing fees)</div><strong className="fs-4">{formatCurrency(amount)}</strong></div>
        <button className="btn btn-sm btn-outline-secondary" type="button" onClick={onBack} disabled={isPaying}>Edit details</button>
      </div>
      <PaymentElement options={{ layout: "tabs" }} />
      {error && <div className="alert alert-danger mt-3 mb-0" role="alert">{error}</div>}
      <button className="btn btn-njr btn-njr-primary w-100 mt-4" type="submit" disabled={!stripe || isPaying}>
        {isPaying ? "Processing…" : `Pay ${formatCurrency(amount)} ❤️`}
      </button>
      <p className="small text-muted text-center mt-3 mb-0">Payment details are securely handled by Stripe.</p>
    </form>
  );
}

export default function DonateForm({ players, playerId, raisedAmount = 4000, goalAmount = 10000 }: DonateFormProps) {
  const playerOptions = useMemo(
    () => players.map((player) => ({ id: player.id, label: player.name })),
    [players]
  );
  const [playerIdFromQuery, setPlayerIdFromQuery] = useState<string>();
  useEffect(() => setPlayerIdFromQuery(new URLSearchParams(window.location.search).get("player") ?? undefined), []);

  const effectivePlayerId = playerId ?? playerIdFromQuery;
  const initialPlayerId = useMemo(() => {
    if (!effectivePlayerId) return "";
    return players.find((player) => player.id.toLowerCase() === effectivePlayerId.toLowerCase())?.id ?? "";
  }, [effectivePlayerId, players]);
  const progressPercent = goalAmount > 0 ? Math.max(0, Math.min(100, (raisedAmount / goalAmount) * 100)) : 0;
  const [amount, setAmount] = useState<number | "">("");
  const [sponsorshipType, setSponsorshipType] = useState<SponsorType>(initialPlayerId ? "Player" : "Team");
  const [selectedPlayerId, setSelectedPlayerId] = useState(initialPlayerId);
  const [playerQuery, setPlayerQuery] = useState("");
  const [showPlayerSuggestions, setShowPlayerSuggestions] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [paymentTotalCents, setPaymentTotalCents] = useState(0);
  const validAmount = typeof amount === "number" && Number.isInteger(amount) && amount >= 1 && amount <= 100000;
  const estimate = validAmount ? calculateDonationTotal(amount * 100) : undefined;
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (initialPlayerId) { setSponsorshipType("Player"); setSelectedPlayerId(initialPlayerId); }
  }, [initialPlayerId]);

  useEffect(() => {
    if (!selectedPlayerId) return;
    const selected = playerOptions.find((option) => option.id === selectedPlayerId);
    if (selected) setPlayerQuery(selected.label);
  }, [playerOptions, selectedPlayerId]);

  const filteredPlayerOptions = useMemo(() => {
    const query = playerQuery.trim().toLowerCase();
    if (!query) return playerOptions;
    return playerOptions.filter((option) => option.label.toLowerCase().includes(query));
  }, [playerOptions, playerQuery]);

  function onPlayerInputChange(value: string) {
    setPlayerQuery(value);
    const query = value.trim().toLowerCase();
    const exact = playerOptions.find((option) => option.label.toLowerCase() === query);
    setSelectedPlayerId(exact?.id ?? "");
  }

  function choosePlayer(playerOption: { id: string; label: string }) {
    setSelectedPlayerId(playerOption.id);
    setPlayerQuery(playerOption.label);
    setShowPlayerSuggestions(false);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const donationAmount = Number(amount);
    if (!Number.isInteger(donationAmount) || donationAmount < 1) return setError("Please enter a whole-dollar donation of at least $1.");
    if (sponsorshipType === "Player" && !selectedPlayerId) return setError("Please choose a player to sponsor.");
    if (!name.trim()) return setError("Please enter your name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("Please enter a valid email address.");
    if (!publishableKey) return setError("Stripe is not configured yet. Add the Stripe environment variables and restart the app.");

    setIsLoading(true);
    try {
      const response = await fetch("/api/stripe/payment-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: donationAmount, sponsorshipType,
          playerId: sponsorshipType === "Player" ? selectedPlayerId : undefined,
          name: name.trim(), email: email.trim() }),
      });
      const result = await response.json();
      if (!response.ok || !result.clientSecret) throw new Error(result.error ?? "Unable to start payment.");
      setClientSecret(result.clientSecret);
      setPaymentTotalCents(result.totalCents);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to start payment.");
    } finally { setIsLoading(false); }
  }

  return (
    <div className="card njr-card"><div className="card-body p-4 p-md-5">
      <h2 id="donateForm" className="mb-2">Donation Form</h2>
      <p className="small mb-4">Support the team securely with Stripe.</p>
      {clientSecret && stripePromise ? (
        <Elements stripe={stripePromise} options={{ clientSecret, appearance: { theme: "stripe", variables: { colorPrimary: "#ff0000", borderRadius: "16px" } } }}>
          <StripePaymentForm amount={paymentTotalCents / 100} onBack={() => setClientSecret("")} />
        </Elements>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <div className="mb-3">
            <label className="form-label fw-bold" htmlFor="sponsorshipType">Donation Target</label>
            <select id="sponsorshipType" className="form-select" value={sponsorshipType} onChange={(event) => setSponsorshipType(event.target.value as SponsorType)} style={{ borderRadius: 16 }}>
              {sponsorTypes.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </div>
          {sponsorshipType === "Player" && <div className="mb-3">
            <label className="form-label fw-bold" htmlFor="playerSponsor">Select Player</label>
            <div className="position-relative">
              <input
                id="playerSponsor"
                type="text"
                className="form-control"
                value={playerQuery}
                onChange={(event) => onPlayerInputChange(event.target.value)}
                onFocus={() => setShowPlayerSuggestions(true)}
                onBlur={() => setTimeout(() => setShowPlayerSuggestions(false), 120)}
                placeholder="Type first or last name"
                autoComplete="off"
                style={{ borderRadius: 16 }}
                required
              />
              {showPlayerSuggestions && filteredPlayerOptions.length > 0 && (
                <ul className="list-group position-absolute w-100 shadow-sm" style={{ zIndex: 20, maxHeight: 220, overflowY: "auto" }}>
                  {filteredPlayerOptions.map((option) => (
                    <li key={option.id} className="list-group-item list-group-item-action" onMouseDown={() => choosePlayer(option)}>
                      {option.label}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <input type="hidden" name="playerId" value={selectedPlayerId} />
            {playerQuery.trim().length > 0 && !selectedPlayerId && (
              <div className="form-text text-danger">Pick a player from the dropdown list.</div>
            )}
          </div>}
          <div id="donationFeeSummary" className="rounded border bg-light p-3 mb-3">
            <p className="small mb-2">Credit card processing fees are added to each donation.</p>
            <div aria-live="polite" aria-atomic="true">
              <div className="d-flex justify-content-between small"><span>Donation</span><span>{estimate ? formatCurrency(Number(amount)) : "—"}</span></div>
              <div className="d-flex justify-content-between small"><span>Credit card processing fees</span><span>{estimate ? formatCurrency(estimate.feeCents / 100) : "—"}</span></div>
              <div className="d-flex justify-content-between fw-bold mt-2"><span>Total charged (CAD)</span><span>{estimate ? formatCurrency(estimate.totalCents / 100) : "—"}</span></div>
            </div>
          </div>
          <div className="mb-3">
            <label className="form-label fw-bold" htmlFor="amount">Donation amount (CAD)</label>
            <input id="amount" type="number" className="form-control" min={1} max={100000} step={1} inputMode="numeric" placeholder="e.g., 50" value={amount}
              onChange={(event) => setAmount(event.target.value === "" ? "" : Number(event.target.value))} aria-describedby="donationFeeSummary" style={{ borderRadius: 16 }} required />
            <div className="form-text">Minimum $1 (whole dollars only)</div>
          </div>
          <div className="mb-3">
            <label className="form-label fw-bold" htmlFor="name">Donor Name</label>
            <input id="name" type="text" className="form-control" placeholder="Your name" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} style={{ borderRadius: 16 }} required />
          </div>
          <div className="mb-4">
            <label className="form-label fw-bold" htmlFor="email">Email</label>
            <input id="email" type="email" className="form-control" placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)} maxLength={254} style={{ borderRadius: 16 }} required />
          </div>
          {error && <div className="alert alert-danger" role="alert">{error}</div>}
          <button className="btn btn-njr btn-njr-primary w-100" type="submit" disabled={isLoading}>{isLoading ? "Preparing secure payment…" : "Continue to Payment"}</button>
        </form>
      )}
      <div className="mt-4">
        <div className="d-flex justify-content-between small mb-2"><span><strong>Raised:</strong> {formatCurrency(raisedAmount)}</span><span><strong>Goal:</strong> {formatCurrency(goalAmount)}</span></div>
        <div className="progress" style={{ height: 16, borderRadius: 999, border: "1px solid rgba(0,0,0,.12)" }}>
          <div className="progress-bar" role="progressbar" style={{ width: `${progressPercent}%`, background: "linear-gradient(90deg,#FF0000,rgba(255,0,0,.72))" }} aria-valuenow={Math.round(progressPercent)} aria-valuemin={0} aria-valuemax={100} />
        </div>
      </div>
    </div></div>
  );
}
