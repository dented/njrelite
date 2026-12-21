// Estimated card pricing: 2.9% + CA$0.30, without tax.
// Gross up the charge so the fee on the entire payment is covered.
export function calculateDonationTotal(donationCents: number) {
  const totalCents = Math.ceil(((donationCents + 30) * 1000) / 971);
  return { totalCents, feeCents: totalCents - donationCents };
}
