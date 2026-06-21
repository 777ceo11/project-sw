import { NextResponse } from "next/server";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { sessionId, persona, qaHistory } = body;

    const webappUrl = process.env.GOOGLE_SHEETS_WEBAPP_URL;
    if (!webappUrl) {
      console.error("GOOGLE_SHEETS_WEBAPP_URL environment variable is missing.");
      return NextResponse.json(
        { error: "Google Sheets Web App URL is not configured." },
        { status: 500 }
      );
    }

    // Forward the POST request to the Google Apps Script Web App
    const response = await fetch(webappUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sessionId,
        persona,
        qaHistory,
      }),
    });

    // Google Apps Script Web App might return a redirect or simple response
    // We just return success if the HTTP request was made successfully
    if (!response.ok) {
      const errorText = await response.text();
      console.error("GAS Web App Error Response:", errorText);
      return NextResponse.json(
        { error: `Google Sheets API responded with status ${response.status}` },
        { status: response.status }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error("save-to-sheet proxy error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to forward request to Google Sheets" },
      { status: 500 }
    );
  }
}
