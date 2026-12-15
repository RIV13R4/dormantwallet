import { Picks } from "@/components/ui";
const PAGES = [{ key: "/settings", name: "Settings" }, { key: "/settings/system", name: "Queues and health" }, { key: "/settings/logs", name: "Logs" }];
export const Tabs = ({ here }: { here: string }) => <div className="mb-4"><Picks label="Administration" value={here} options={PAGES} href={(k) => k!} /></div>;
