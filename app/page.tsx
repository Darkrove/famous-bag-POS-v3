import { redirect } from "next/navigation";
import { auth } from "@/auth";

// POS v3 has no customer homepage: root goes straight to login/dashboard.
export default async function RootPage() {
  const session = await auth();
  redirect(session?.user ? "/dashboard/pos" : "/login");
}
