import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAuthenticatedActor } from "@/lib/auth-guard";
import { AppShell } from "@/components/layout/app-shell";

async function AuthenticatedPlatformShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const actor = await getAuthenticatedActor();
  if (!actor) {
    redirect("/signin");
  }

  return (
    <AppShell
      user={{
        name: actor.name,
        email: actor.email,
      }}
    >
      {children}
    </AppShell>
  );
}

export default function PlatformLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
          Loading Engineering Operations workspace...
        </div>
      }
    >
      <AuthenticatedPlatformShell>{children}</AuthenticatedPlatformShell>
    </Suspense>
  );
}
