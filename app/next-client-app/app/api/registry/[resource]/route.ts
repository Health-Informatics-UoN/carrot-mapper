import { NextResponse, type NextRequest } from "next/server";
import { getServerSession } from "next-auth";
import { options as authOptions } from "@/auth/options";
import { apiUrl } from "@/constants";

/** Registry list endpoints the client-side search may query. */
const RESOURCES: Record<string, string> = {
  mappings: "v2/registry/mappings/",
  "mapping-sets": "v2/registry/mapping-sets/",
};

/**
 * Proxies registry list searches for the browser. Unlike a server action,
 * a GET Route Handler runs concurrently and can be aborted: the client's
 * AbortSignal cancels this request, and `request.signal` passes that on to
 * the Django fetch. Public: the session token is sent only when there is one,
 * so visibility is still enforced by the API.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ resource: string }> },
) {
  const { resource } = await params;
  const path = RESOURCES[resource];
  if (!path) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const session = await getServerSession(authOptions);
  const token = session?.access_token;
  const query = request.nextUrl.searchParams.toString();

  try {
    const backendResponse = await fetch(
      `${apiUrl}/api/${path}${query ? `?${query}` : ""}`,
      {
        headers: token ? { Authorization: `JWT ${token}` } : {},
        cache: "no-store",
        signal: request.signal,
      },
    );
    return new NextResponse(backendResponse.body, {
      status: backendResponse.status,
      headers: {
        "content-type":
          backendResponse.headers.get("content-type") ?? "application/json",
        "cache-control": "no-store",
      },
    });
  } catch (error) {
    if (request.signal.aborted) {
      // The client gave up on this request; nobody reads the response.
      return new NextResponse(null, { status: 499 });
    }
    // Django couldn't be reached (down, restarting, network failure).
    console.error(`Error in registry ${resource} proxy:`, error);
    return NextResponse.json(
      { error: "The registry service could not be reached." },
      { status: 502 },
    );
  }
}
