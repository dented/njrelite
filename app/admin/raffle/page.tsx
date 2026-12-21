import Link from "next/link";
import { drawState, orders, raffleSalesClosed, raffleSalesEndIso, summarize } from "@/lib/raffle";

export const dynamic = "force-dynamic";

export default async function RaffleAdmin({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const manual = typeof query.manual === "string" ? query.manual : "";
  const manualMessage = typeof query.message === "string" ? query.message : "Unable to issue manual tickets.";
  const manualOrder = typeof query.manualOrder === "string" ? query.manualOrder : "";
  const manualCount = Number(query.manualCount);
  const manualExisting = query.manualExisting === "1";
  const { winner } = await drawState();
  const salesClosed = raffleSalesClosed();
  const salesEndIso = raffleSalesEndIso();
  const rows = await orders();
  const { entries, pot } = summarize(rows);
  const buyer = rows.find(row => row.sk === winner?.orderId);
  const money = (cents: number) => (cents / 100).toLocaleString("en-CA", { style: "currency", currency: "CAD" });
  return <main id="main" className="container py-5">
    <Link href="/admin">← Admin</Link>
    <h1 className="mt-3">50/50 · Test draw T01</h1>
    <p className="lead">{entries} tickets · {money(pot)} pot · {money(pot / 2)} winner’s share</p>
    {manual === "success" ? <div className="alert alert-success" role="status">
      {manualExisting ? "Tickets already existed for reference" : "Manual tickets issued"}
      {manualOrder ? ` (${manualOrder})` : ""}.
      {Number.isFinite(manualCount) ? ` ${manualCount} ticket${manualCount === 1 ? "" : "s"} ready.` : ""}
    </div> : null}
    {manual === "error" ? <div className="alert alert-danger" role="alert">{manualMessage}</div> : null}
    <section className="card p-4 mb-4">
      <p>Sales close automatically at <time dateTime={salesEndIso}>July 31, 2027 at 11:59 PM ET</time>.</p>
      {winner ? <>
        <h2>Winning ticket: {winner.ticket}</h2>
        <p>{buyer?.name} · {buyer?.email} · {buyer?.phone}</p>
        <small>Drawn {winner.drawnAt} from {winner.entries} tickets · {money(winner.pot / 2)} prize</small>
      </> : entries ? salesClosed ? <form method="post" action="/api/admin/raffle">
        <p>Every issued ticket has one chance. The result is final.</p>
        <label className="d-block mb-3"><input type="checkbox" required name="confirm" /> I understand this cannot be undone.</label>
        <button className="btn btn-danger" name="action" value="draw">
          Draw one test winner
        </button>
      </form> : <p>Sales are currently open. Drawing is enabled after sales close.</p> : <p>No tickets issued yet.</p>}
    </section>
    <section className="card p-4 mb-4">
      <h2 className="h4">Issue tickets manually</h2>
      <p className="mb-3">Use this for offline payments or a completed Stripe charge that did not return ticket codes in time.</p>
      <form method="post" action="/api/admin/raffle" className="row g-3">
        <input type="hidden" name="action" value="manual-issue" />
        <div className="col-md-4">
          <label className="form-label" htmlFor="manual-name">Buyer name</label>
          <input id="manual-name" className="form-control" name="name" maxLength={120} required />
        </div>
        <div className="col-md-4">
          <label className="form-label" htmlFor="manual-email">Buyer email</label>
          <input id="manual-email" type="email" className="form-control" name="email" maxLength={254} required />
        </div>
        <div className="col-md-4">
          <label className="form-label" htmlFor="manual-phone">Buyer phone</label>
          <input id="manual-phone" className="form-control" name="phone" maxLength={30} />
        </div>
        <div className="col-md-4">
          <label className="form-label" htmlFor="manual-player">Supporting player</label>
          <input id="manual-player" className="form-control" name="playerName" maxLength={120} />
        </div>
        <div className="col-md-4">
          <label className="form-label" htmlFor="manual-tickets">Ticket count</label>
          <select id="manual-tickets" className="form-select" name="tickets" defaultValue="1">
            <option value="1">1 ticket · {money(1000)}</option>
            <option value="3">3 tickets · {money(2500)}</option>
          </select>
        </div>
        <div className="col-md-4">
          <label className="form-label" htmlFor="manual-reference">Reference</label>
          <input id="manual-reference" className="form-control" name="reference" maxLength={120} />
          <small className="text-muted">Optional. Use Stripe payment intent ID or receipt ID for safe retries.</small>
        </div>
        <div className="col-12">
          <button className="btn btn-primary" type="submit">Issue manual tickets</button>
        </div>
      </form>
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
