import { Planned } from "@/components/planned";
export const metadata = { title: "Vulnerability Intelligence" };
export default function Page() {
  return <Planned title="Vulnerability Intelligence" phase={5} text="A reference library of documented weaknesses in wallet software and its cryptography." will={["Collect entries from NVD, CVE, GitHub advisories, Bitcoin Core and Electrum.", "Keep source, date, affected versions, severity and link for each one.", "Show which advisories date from the period in which an address was first used, marked as context and not as evidence."]}
    wont={["Claim that a wallet is vulnerable because it is old.", "Claim which software created an address without verifiable evidence.", "Test whether a given address has weak keys: repeated signatures, faulty random generators or phrases turned into keys."]} />;
}
