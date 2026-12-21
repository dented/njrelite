import Link from "next/link";
import { drawState, orders, summarize } from "@/lib/raffle";

export const dynamic = "force-dynamic";

export default async function RaffleAdmin() {
  const { winner, closedAt } = await drawState();
  const rows = await orders();
  const { entries, pot } = summarize(rows);
  const buyer = rows.find(row => row.sk === winner?.orderId);
  const money = (cents: number) => (cents / 100).toLocaleString("en-CA", { style: "currency", currency: "CAD" });
  return <main id="main" className="container py-5">
    <Link href="/admin">← Admin</Link>
    <h1 className="mt-3">50/50 · Test draw T01</h1>
    <p className="lead">{entries} tickets · {money(pot)} pot · {money(pot / 2)} winner’s share</p>
    <section className="card p-4 mb-4">
      {closedAt && <p>Sales closed: {closedAt}</p>}
      {winner ? <>
        <h2>Winning ticket: {winner.ticket}</h2>
        <p>{buyer?.name} · {buyer?.email} · {buyer?.phone}</p>
        <small>Drawn {winner.drawnAt} from {winner.entries} tickets · {money(winner.pot / 2)} prize</small>
      </> : entries ? <form method="post" action="/api/admin/raffle">
        <p>{closedAt ? "Every issued ticket has one chance. The result is final." :
          "Reconcile Stripe payments before closing. Payments recorded after closing are excluded and flagged below."}</p>
        <label className="d-block mb-3"><input type="checkbox" required name="confirm" /> I understand this cannot be undone.</label>
        <button className="btn btn-danger" name="action" value={closedAt ? "draw" : "close"}>
          {closedAt ? "Draw one test winner" : "Close test sales"}
        </button>
      </form> : <p>No tickets issued yet.</p>}
    </section>
    <h2>Ticket register</h2>
    <div className="table-responsive"><table className="table">
      <thead><tr><th>Buyer</th><th>Supporting</th><th>Contact</th><th>Paid</th><th>Ticket references</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.sk}>
        <td>{row.name || "—"}</td><td>{row.playerName || "Entire team"}</td><td>{row.email}<br />{row.phone}</td><td>{money(row.amountCents)}</td>
        <td>{row.tickets.length ? <details><summary>{row.tickets[0]} {row.tickets.length > 1 && `(+${row.tickets.length - 1})`}</summary>
          {row.tickets.join(", ")}</details> : <strong className="text-danger">Late payment · review {row.sk}</strong>}</td>
      </tr>)}</tbody>
    </table></div>
  </main>;
}
