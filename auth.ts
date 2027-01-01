import { cookies } from "next/headers";
import authConfig from "@/auth.config";
import { env } from "@/env.mjs";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { UserRole } from "@prisma/client";
import NextAuth, { type DefaultSession } from "next-auth";

import { db } from "@/lib/db";
import {
  isBootstrapAdminEmail,
  isEmailAllowlistedForRegistration,
  normalizeEmail,
} from "@/lib/signin-allowlist";
import {
  INVITE_COOKIE_NAME,
  isInviteValidForEmail,
} from "@/lib/invite-token";
import { getUserById } from "@/lib/user";

// More info: https://authjs.dev/getting-started/typescript#module-augmentation
declare module "next-auth" {
  interface Session {
    user: {
      role: UserRole;
    } & DefaultSession["user"];
  }
}

/**
 * Ensure the BOOTSTRAP_ADMIN_EMAIL account has the ADMIN role. Used when
 * the sign-in came through an already-linked OAuth account, where the
 * signIn callback returns before the existing-user lookup. No-op if the
 * account does not exist yet or is already ADMIN.
 */
async function ensureBootstrapAdminRole(email: string) {
  const { count } = await db.user.updateMany({
    where: {
      email: { equals: email, mode: "insensitive" },
      role: { not: UserRole.ADMIN },
    },
    data: { role: UserRole.ADMIN },
  });
  if (count > 0) {
    console.info(
      `[auth] Promoted BOOTSTRAP_ADMIN_EMAIL account ${email} to ADMIN.`,
    );
  }
}

export const {
  handlers: { GET, POST },
  auth,
} = NextAuth({
  adapter: PrismaAdapter(db),
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
    // Without this, NextAuth sends denied/failed sign-ins (e.g. the
    // signIn callback returning false for a non-invited email) to its
    // built-in /api/auth/error page showing the raw "AccessDenied" code.
    error: "/auth/error",
  },
  callbacks: {
    // Registration is invite-only: existing users can always sign in, but a
    // new account is only created for an email with a valid invitation
    // (admin-generated 1-hour invite link, accepted in this browser so the
    // invite cookie is present) or listed in ALLOWED_SIGNIN_EMAILS.
    //
    // Bootstrap exceptions, so a fresh database is not locked out forever
    // (nobody exists yet who could send the first invitation):
    //   1. BOOTSTRAP_ADMIN_EMAIL (if set) may always register/sign in and
    //      is ensured the ADMIN role.
    //   2. If the User table is completely empty, the first registration
    //      is allowed; events.createUser promotes that first account to
    //      ADMIN.
    // On a database that already has users, rule 2 never applies and
    // invite-only behaviour is unchanged.
    //
    // Returning false here runs before the adapter creates a user, so no
    // partial accounts are left behind. For the email (magic link) provider
    // this also runs before the verification email is sent.
    async signIn({ user, account }) {
      const email = normalizeEmail(user?.email);
      const isBootstrapAdmin = isBootstrapAdminEmail(email);

      // Already-linked OAuth account (covers providers that may not return
      // an email, e.g. a private GitHub email): always allowed.
      if (account?.provider && account.providerAccountId) {
        const existingAccount = await db.account.findUnique({
          where: {
            provider_providerAccountId: {
              provider: account.provider,
              providerAccountId: account.providerAccountId,
            },
          },
          select: { id: true },
        });
        if (existingAccount) {
          // Self-healing: the configured bootstrap admin is always ADMIN,
          // even if its role was changed after registration.
          if (isBootstrapAdmin && email) {
            await ensureBootstrapAdminRole(email);
          }
          return true;
        }
      }

      if (!email) return false;

      // Existing user signing in (any provider): always allowed, whether or
      // not their email is on the allowlist.
      const existingUser = await db.user.findFirst({
        where: { email: { equals: email, mode: "insensitive" } },
        select: { id: true, role: true },
      });
      if (existingUser) {
        if (isBootstrapAdmin && existingUser.role !== UserRole.ADMIN) {
          await db.user.update({
            where: { id: existingUser.id },
            data: { role: UserRole.ADMIN },
          });
          console.info(
            `[auth] Promoted BOOTSTRAP_ADMIN_EMAIL account ${email} to ADMIN.`,
          );
        }
        return true;
      }

      // New registration. Bootstrap admin first: no invitation needed;
      // events.createUser grants the ADMIN role once the row exists.
      if (isBootstrapAdmin) {
        console.info(
          `[auth] Allowing registration for BOOTSTRAP_ADMIN_EMAIL ${email}.`,
        );
        return true;
      }

      // Otherwise only with a valid invitation for this exact email, or
      // for allowlisted emails. The invite token is re-verified here
      // (signature + expiry + email match), so a forwarded invite link
      // cannot register a different email address.
      if (isEmailAllowlistedForRegistration(email)) return true;

      try {
        const inviteToken = cookies().get(INVITE_COOKIE_NAME)?.value;
        if (isInviteValidForEmail(inviteToken, email, env.AUTH_SECRET)) {
          return true;
        }
      } catch {
        // No request cookie context — fall through to the bootstrap check.
      }

      // Empty-database fallback: the very first account may register
      // without an invitation and becomes ADMIN (see events.createUser).
      // As soon as one user exists this branch is unreachable, so existing
      // databases keep strict invite-only registration.
      const userCount = await db.user.count();
      if (userCount === 0) {
        console.info(
          `[auth] User table is empty; allowing first registration for ${email} (will become ADMIN).`,
        );
        return true;
      }

      return false;
    },

    async session({ token, session }) {
      if (session.user) {
        if (token.sub) {
          session.user.id = token.sub;
        }

        if (token.email) {
          session.user.email = token.email;
        }

        if (token.role) {
          session.user.role = token.role;
        }

        session.user.name = token.name;
        session.user.image = token.picture;
      }

      return session;
    },

    async jwt({ token }) {
      if (!token.sub) return token;

      const dbUser = await getUserById(token.sub);

      if (!dbUser) return token;

      token.name = dbUser.name;
      token.email = dbUser.email;
      token.picture = dbUser.image;
      token.role = dbUser.role;

      return token;
    },
  },
  events: {
    // Runs after the adapter has created the user row (default role USER).
    async createUser({ user }) {
      // The invite has served its purpose once the account exists; clear
      // the cookie. Best-effort: it also expires on its own within the
      // hour, and it only ever matched the email that just registered.
      try {
        cookies().delete(INVITE_COOKIE_NAME);
      } catch {
        // Not in a request context where cookies can be set — ignore.
      }

      if (!user.id) return;

      // Bootstrap promotion:
      // - the BOOTSTRAP_ADMIN_EMAIL account always becomes ADMIN;
      // - otherwise, the first account ever created in this database
      //   (the empty-User-table fallback in the signIn callback) becomes
      //   ADMIN, so a fresh database gets an admin who can then invite
      //   everyone else. Later registrations are never promoted here.
      //
      // Serialised with a Postgres advisory lock so two simultaneous
      // first sign-ins cannot both promote: the second one observes the
      // ADMIN created by the first. The earliest-user check additionally
      // guarantees only the first account qualifies, even if an existing
      // database somehow has users but no admin.
      try {
        await db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext('famous-bag-pos-v3-bootstrap-admin'))) AS bootstrap_lock`;

          if (isBootstrapAdminEmail(user.email)) {
            await tx.user.update({
              where: { id: user.id },
              data: { role: UserRole.ADMIN },
            });
            console.info(
              `[auth] Promoted BOOTSTRAP_ADMIN_EMAIL account ${normalizeEmail(user.email)} to ADMIN.`,
            );
            return;
          }

          const earliestUser = await tx.user.findFirst({
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { id: true },
          });
          if (earliestUser?.id !== user.id) return;

          const adminCount = await tx.user.count({
            where: { role: UserRole.ADMIN },
          });
          if (adminCount > 0) return;

          await tx.user.update({
            where: { id: user.id },
            data: { role: UserRole.ADMIN },
          });
          console.info(
            `[auth] Promoted first user ${normalizeEmail(user.email)} to ADMIN (empty-database bootstrap).`,
          );
        });
      } catch (error) {
        // Sign-in itself has already succeeded; do not fail it because
        // promotion hiccuped. Setting BOOTSTRAP_ADMIN_EMAIL and signing
        // in again re-promotes the account (see the signIn callback).
        console.error("[auth] Bootstrap admin promotion failed:", error);
      }
    },
  },
  ...authConfig,
  debug: process.env.NODE_ENV !== "production"
});
