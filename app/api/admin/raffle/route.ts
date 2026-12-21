import { closeDraw, runDraw } from "@/lib/raffle";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== request.headers.get("host")) {
    return new Response("Forbidden", { status: 403 });
  }
  const data = await request.formData();
  if (data.get("confirm") !== "on") return new Response("Confirmation required", { status: 400 });
  try {
    if (data.get("action") === "close") await closeDraw();
    else if (data.get("action") === "draw") await runDraw();
    else return new Response("Invalid action", { status: 400 });
  } catch (error) {
    if (!(error instanceof Error && error.name === "ConditionalCheckFailedException")) throw error;
  }
  return NextResponse.redirect(new URL("/admin/raffle", origin), 303);
}
