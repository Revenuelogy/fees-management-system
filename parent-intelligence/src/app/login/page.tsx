import { UsersRound } from "lucide-react";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" && /^\/(?![/\\])/.test(sp.next) ? sp.next : "/";
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[820px] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(88,86,214,0.18),transparent)] blur-2xl"
      />
      <div className="animate-rise relative w-full max-w-[380px]">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-5 flex size-16 items-center justify-center rounded-[20px] bg-gradient-to-b from-[#7a78ff] to-[#4b49c8] text-white shadow-[0_8px_24px_rgba(75,73,200,0.35)]">
            <UsersRound className="size-8" strokeWidth={2.2} />
          </div>
          <h1 className="text-title1 font-bold text-ink">Parent Intelligence</h1>
          <p className="mt-1.5 text-body text-ink-2">Sign in with your school account</p>
        </div>
        <div className="rounded-[28px] bg-surface p-7 shadow-card">
          <LoginForm next={next} />
        </div>
        <p className="mt-6 text-center text-footnote text-muted">Same login as the Fees app.</p>
      </div>
    </main>
  );
}
