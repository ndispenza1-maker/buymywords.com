import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { createOnboardingLink } from "@/lib/connect";
import { checkUserAgent, isRateLimited } from "@/lib/security";

export const runtime = "nodejs";

const DEFAULT_ORIGIN = "https://www.themallofprojects.com";

/**
 * Owner-only: create/reuse the Express connected account and hand back the
 * hosted Stripe onboarding URL. The owner's bank details are entered at Stripe.
 */
export async function POST(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const blocked = checkUserAgent(req);
  if (blocked) {
    return NextResponse.json({ error: blocked }, { status: 403 });
  }

  if (isRateLimited(`connect-onboard:${user.id}`, 6, 10 * 60 * 1000)) {
    return NextResponse.json(
      { error: "Too many attempts. Please wait a few minutes." },
      { status: 429 }
    );
  }

  const origin = req.headers.get("origin") || DEFAULT_ORIGIN;

  const result = await createOnboardingLink(user.id, origin);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ url: result.url });
}
