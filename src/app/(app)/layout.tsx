import { redirect } from "next/navigation";
import { Nav } from "@/components/nav";
import { currentUser } from "@/server/auth";
import { db } from "@/server/db";
import pkg from "../../../package.json";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const unread = await db.alert.count({ where: { readAt: null } });
  return <div className="lg:flex"><Nav user={user.username} unread={unread} version={pkg.version} /><main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8"><div className="mx-auto max-w-[1440px]">{children}</div></main></div>;
}
