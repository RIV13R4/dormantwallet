import { Planned } from "@/components/planned";
export const metadata = { title: "Exposure Intelligence" };
export default function Page() {
  return <Planned title="Exposure Intelligence" phase={5} text="Publicly documented incidents: exposed backups, leaked application databases, insecure custody." will={["Record the incident, organisation, date, technology, impact, remedy and public source."]} wont={["Download or index leaked seed phrases, keys or passwords.", "Match leaked credentials with addresses.", "Open private backup repositories or keep personal data."]} />;
}
