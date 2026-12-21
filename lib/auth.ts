import NextAuth from "next-auth";
import Google from "next-auth/providers/google";

const superAdminEmail = "kaphandavid99@gmail.com";

export const isGoogleAuthConfigured = () => Boolean(
  process.env.AUTH_SECRET &&
  process.env.AUTH_GOOGLE_ID &&
  process.env.AUTH_GOOGLE_SECRET,
);

const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  session: { strategy: "jwt" },
  pages: { signIn: "/admin" },
  callbacks: {
    async signIn({ profile }) {
      return profile?.email_verified === true &&
        typeof profile.email === "string" &&
        profile.email.toLowerCase() === superAdminEmail;
    },
  },
});

export { handlers, auth, signIn, signOut };

export async function isSuperAdmin() {
  if (!isGoogleAuthConfigured()) return false;
  const session = await auth();
  return session?.user?.email?.toLowerCase() === superAdminEmail;
}

export async function getSuperAdminAccess() {
  if (!isGoogleAuthConfigured()) return "unconfigured" as const;
  const session = await auth();
  const email = session?.user?.email;
  if (!email) return "unauthenticated" as const;
  return email.toLowerCase() === superAdminEmail ? "authorized" as const : "forbidden" as const;
}

export async function requireSuperAdmin() {
  const access = await getSuperAdminAccess();
  if (access === "authorized") return null;
  const status = access === "unconfigured" ? 503 : access === "forbidden" ? 403 : 401;
  const message = access === "unconfigured"
    ? "Google sign-in is not configured on the server."
    : access === "forbidden"
      ? "This account is not permitted to manage Sermon Bridge."
      : "Sign in with the super-admin Google account to continue.";
  return Response.json({ error: message }, { status });
}
