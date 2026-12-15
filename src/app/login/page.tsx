import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentUser } from "@/server/auth";
import { LoginForm } from "./form";

export const metadata: Metadata = { title: "Sign in" };
export default async function Login() {
  if (await currentUser()) redirect("/");
  return (
    <main className="grid min-h-screen place-items-center p-5">
      <div className="panel w-full max-w-sm p-7">
        <h1 className="text-2xl font-semibold tracking-tight text-acid">DORMANTWALLET</h1>
        <p className="mt-1 mb-6 text-soft">Discover the dormant. Understand the blockchain.</p>
        <LoginForm />
      </div>
    </main>
  );
}
