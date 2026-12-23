import { redirect } from "next/navigation";
import { getAuthenticatedActor } from "@/lib/auth-guard";
import { AppShell } from "@/components/layout/app-shell";

export const dynamic = "force-dynamic";

export default async function PlatformLayout({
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
