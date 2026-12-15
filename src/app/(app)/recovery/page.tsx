import { Planned } from "@/components/planned";
export const metadata = { title: "Recovery Lab" };
export default function Page() {
  return <Planned title="Recovery Lab" phase={6} text="Help for owners restoring their own wallets from their own backups." will={["Identify the format of a backup file and the software that wrote it.", "Check its integrity and explain how to restore it.", "Verify on your own machine that the restored wallet gives the expected address."]} wont={["Send a seed phrase, key or password to this server, or store one.", "Guess passwords or keys.", "Work with wallets that belong to someone else."]} />;
}
