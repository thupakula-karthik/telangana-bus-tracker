
import { connection, NextRequest, NextResponse } from "next/server";
export async function GET(request: NextRequest) {
  await connection();

  try {
    const { searchParams } = new URL(request.url);

    const from = (searchParams.get("from") || "").trim();
    const to = (searchParams.get("to") || "").trim();
    const time = (searchParams.get("time") || "08:00").trim();

    if (!from || !to) {
      return NextResponse.json(
        {
          error: "Please provide both boarding and destination locations.",
        },
        { status: 400 }
      );
    }

    const apiUrl = new URL(
      "https://api.reclaim.city/transit/v1/plan"
    );

    apiUrl.searchParams.set("system", "tgsrtc");
    apiUrl.searchParams.set("from", from);
    apiUrl.searchParams.set("to", to);
    apiUrl.searchParams.set("time", time);

    const response = await fetch(apiUrl.toString(), {
      cache: "no-store",
      headers: {
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      return NextResponse.json(
        {
          error: "The TGSRTC journey service is temporarily unavailable.",
        },
        { status: response.status }
      );
    }

    const data = await response.json();

    return NextResponse.json(data);
  } catch (error) {
    console.error("Journey API error:", error);

    return NextResponse.json(
      { error: "Unable to retrieve journey information." },
      { status: 500 }
    );
  }
}
