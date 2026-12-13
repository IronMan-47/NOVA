import { NextResponse } from "next/server";
import { getReleasesPayload } from "@/lib/releases";

export const revalidate = 300;

export async function GET() {
  const payload = await getReleasesPayload();
  return NextResponse.json(payload);
}
