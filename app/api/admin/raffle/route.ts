import { issueManualTickets, runDraw } from "@/lib/raffle";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host")) {
    return new Response("Forbidden", { status: 403 });
  }
  const data = await request.formData();
  const action = data.get("action");
  try {
    if (action === "draw") {
      if (data.get("confirm") !== "on") return new Response("Confirmation required", { status: 400 });
      await runDraw();
    } else if (action === "manual-issue") {
      const email = String(data.get("email") || "").trim();
      const tickets = Number(data.get("tickets"));
      const issued = await issueManualTickets({
        tickets,
        email,
        reference: String(data.get("reference") || "").trim() || undefined,
        name: String(data.get("name") || "").trim() || undefined,
        phone: String(data.get("phone") || "").trim() || undefined,
        playerName: String(data.get("playerName") || "").trim() || undefined,
      });
      const redirect = new URL("/admin/raffle", origin);
      redirect.searchParams.set("manual", "success");
      redirect.searchParams.set("manualOrder", issued.orderId);
      redirect.searchParams.set("manualCount", String(issued.tickets.length));
      if (!issued.created) redirect.searchParams.set("manualExisting", "1");
      return NextResponse.redirect(redirect, 303);
    } else return new Response("Invalid action", { status: 400 });
  } catch (error) {
    if (action === "manual-issue") {
      const redirect = new URL("/admin/raffle", origin);
      redirect.searchParams.set("manual", "error");
      redirect.searchParams.set("message", error instanceof Error ? error.message : "Unable to issue tickets");
      return NextResponse.redirect(redirect, 303);
    }
    if (!(error instanceof Error && error.name === "ConditionalCheckFailedException")) throw error;
  }
  return NextResponse.redirect(new URL("/admin/raffle", origin), 303);
}
