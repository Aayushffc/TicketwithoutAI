import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";

export interface AuthenticatedActor {
  id: string;
  email: string;
  name: string;
}

export async function getAuthenticatedActor(): Promise<AuthenticatedActor | null> {
  const session = await auth();
  if (!session?.user?.email) return null;

  const u = session.user as unknown as {
    id?: string;
    email: string;
    name?: string | null;
  };

  return {
    id: u.id ?? "",
    email: u.email,
    name: u.name ?? u.email,
  };
}

export async function requireApiAuth(): Promise<
  | { actor: AuthenticatedActor; errorResponse?: never }
  | { actor?: never; errorResponse: NextResponse }
> {
  const actor = await getAuthenticatedActor();
  if (!actor) {
    return {
      errorResponse: NextResponse.json(
        { error: "Authentication required." },
        { status: 401 }
      ),
    };
  }

  return { actor };
}
