import { connection } from "next/server";
import { Suspense } from "react";
import { AppShell } from "@/app/components/app-shell";
import { AdminDashboard } from "@/app/components/admin-dashboard";
import { getSuperAdminAccess, isGoogleAuthConfigured } from "@/lib/auth";

export default function AdminPage() {
  return (
    <AppShell>
      <Suspense fallback={<p className="text-sm text-slate-500">Loading super-admin access…</p>}>
        <AdminContent />
      </Suspense>
    </AppShell>
  );
}

async function AdminContent() {
  await connection();
  const configured = isGoogleAuthConfigured();
  const access = configured ? await getSuperAdminAccess() : "unconfigured";

  return <AdminDashboard configured={configured} authorized={access === "authorized"} />;
}
