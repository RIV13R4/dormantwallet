import { redirect } from "next/navigation";
import { Nav } from "@/components/nav";
import { currentUser } from "@/server/auth";
import { db } from "@/server/db";
import pkg from "../../../package.json";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  const published = user.username === "admin" && !!(await db.setting.findUnique({ where: { key: "auth:published-password" } }));
  const unread = await db.alert.count({ where: { readAt: null } });
  const unreadEcdsa = await db.ecdsaAnalysis.count({ where: { status: "DONE", viewedAt: null } });
  return <div className="lg:flex"><Nav user={user.username} unread={unread} unreadEcdsa={unreadEcdsa} version={pkg.version} /><main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8"><div className="mx-auto max-w-[1440px]">{published && <p className="panel mb-4 border-[#5a4713] px-4 py-3 text-sm text-[#f3cf7a]">You are using the default password, which is public. Change it before you let anyone else reach this application: see “First sign in” in the README.</p>}{children}</div></main></div>;
}
