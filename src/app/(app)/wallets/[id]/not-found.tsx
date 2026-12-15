import Link from "next/link";
export default function NotFound() {
  return <div className="panel p-8 text-center"><h1 className="text-xl font-semibold">That wallet is not in the index</h1><p className="mt-1 mb-4 text-soft">You can add any public address from the explorer.</p><Link href="/explorer" className="btn btn-main">Open the explorer</Link></div>;
}
