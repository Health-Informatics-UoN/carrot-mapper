import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { options as authOptions } from "@/auth/options";
import { apiUrl } from "@/constants";

/**
 * Streams a mapping set version's SSSOM file from the registry API. Public:
 * the session token is sent only when there is one, so submitters and admins
 * can also download draft versions.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ setId: string; versionId: string }> },
) {
  try {
    const { setId, versionId } = await params;
    const session = await getServerSession(authOptions);
    const token = session?.access_token;

    const backendResponse = await fetch(
      `${apiUrl}/api/v2/registry/mapping-sets/${encodeURIComponent(setId)}/versions/${encodeURIComponent(versionId)}/download/`,
      {
        headers: token ? { Authorization: `JWT ${token}` } : {},
        cache: "no-store",
      },
    );

    if (!backendResponse.ok) {
      return new NextResponse(backendResponse.body, {
        status: backendResponse.status,
        statusText: backendResponse.statusText,
      });
    }

    const headers = new Headers({
      "cache-control": "no-cache, no-store, must-revalidate",
    });
    for (const name of ["content-type", "content-disposition", "content-length"]) {
      const value = backendResponse.headers.get(name);
      if (value) headers.set(name, value);
    }
    return new NextResponse(backendResponse.body, { status: 200, headers });
  } catch (error) {
    console.error("Error in registry download proxy:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
