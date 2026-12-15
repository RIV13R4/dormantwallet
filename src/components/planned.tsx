import { PageHead, Panel } from "./ui";

/** Modules that do not exist yet say so. No sample figures. */
export function Planned({ title, phase, text, will, wont }: { title: string; phase: number; text: string; will: string[]; wont: string[] }) {
  return (
    <>
      <PageHead title={title} text={text} />
      <p className="panel mb-4 border-[#5a4713] px-4 py-3 text-[#f3cf7a]">Not built yet: this module belongs to phase {phase}. There is no data here, real or simulated.</p>
      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="What it will do"><ul className="list-disc space-y-1.5 pl-5 text-soft">{will.map((x) => <li key={x}>{x}</li>)}</ul></Panel>
        <Panel title="What it will never do"><ul className="list-disc space-y-1.5 pl-5 text-soft">{wont.map((x) => <li key={x}>{x}</li>)}</ul></Panel>
      </div>
    </>
  );
}
