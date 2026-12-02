"use client";

import { useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, FileText, GripVertical, Layers, Minus, Plus, UserRound } from "lucide-react";

const sections = [
  ["Cover", "proposal-title"], ["Executive Summary", "proposal-summary"],
  ["Our Solution", "proposal-scope"], ["Scope & Deliverables", "proposal-deliverables"],
  ["Assumptions", "proposal-assumptions"], ["Exclusions", "proposal-exclusions"],
  ["Timeline", "proposal-timeline"], ["Investment", "item-description"],
] as const;

export function ProposalStudio({ editor, details, canWrite }: { editor: ReactNode; details: ReactNode; canWrite: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string>("Cover");
  const [tab, setTab] = useState("Content");
  const [editing, setEditing] = useState(true);
  const [zoom, setZoom] = useState(100);
  const [draft, setDraft] = useState({ title: "Your next great project", summary: "A tailored development and growth engagement", recipient: "Select a CRM lead", body: "" });
  function syncDraft() {
    const form = container.current?.querySelector("form");
    if (!form) return;
    const data = new FormData(form);
    const selected = form.querySelector<HTMLSelectElement>("select[name=leadId]");
    const field = sections.find(([label]) => label === active)?.[1];
    setDraft({ title: String(data.get("title") || "Your next great project"), summary: String(data.get("summary") || "A tailored development and growth engagement"), recipient: selected?.selectedOptions[0]?.textContent || "Select a CRM lead", body: field ? form.querySelector<HTMLInputElement>(`#${field}`)?.value || "" : "" });
  }
  function selectSection(label: string, id: string) {
    setActive(label); setTab("Content"); setEditing(true);
    requestAnimationFrame(() => { const field = container.current?.querySelector<HTMLInputElement>(`#${id}`); field?.focus(); field?.scrollIntoView({ block: "center", behavior: "smooth" }); syncDraft(); });
  }
  return <main className="proposal-studio">
    <div className="atelier-breadcrumb"><Link href="/app">⌂</Link><span>/</span><Link href="/app/proposals">Proposals</Link><span>/</span><strong>New proposal</strong></div>
    <div className="atelier-toolbar"><div role="tablist" aria-label="Proposal workspace">{["Content", "Preview", "Versions"].map(label => <button key={label} role="tab" type="button" aria-selected={tab === label} onClick={() => { setTab(label); setEditing(false); }}>{label}</button>)}</div><Link href="/app/kits" className="atelier-button"><Layers size={14} />Capability kit</Link>{canWrite && <button type="button" className="atelier-button" onClick={() => setEditing(true)}>Edit draft</button>}<button type="button" className="atelier-primary" onClick={() => { setTab("Content"); setEditing(true); }}>Review proposal <ArrowRight size={15} /></button></div>
    {tab === "Versions" ? <section className="atelier-versions"><h1>Proposal workspace</h1><p>Open a saved proposal to review its immutable versions and approval history.</p>{details}</section> : <div className={`atelier-grid ${tab === "Preview" ? "atelier-preview-only" : ""}`}>
      <aside className="atelier-outline"><h2>Proposal content</h2><p>Create a tailored proposal for your client.</p><nav aria-label="Proposal sections">{sections.map(([label, id]) => <button type="button" key={id} aria-current={active === label ? "true" : undefined} onClick={() => selectSection(label, id)}><GripVertical size={13} /><FileText size={14} /><span>{label}</span><span>···</span></button>)}</nav><Link className="atelier-button" href="/app/kits"><Plus size={14} />Your capability kit</Link></aside>
      <section className="atelier-canvas" aria-label="Proposal document preview"><div className="atelier-canvas-tools"><span>A4 (210 × 297 mm)</span><div><button type="button" aria-label="Zoom out" onClick={() => setZoom(value => Math.max(60, value - 10))}><Minus size={13} /></button><span>{zoom}%</span><button type="button" aria-label="Zoom in" onClick={() => setZoom(value => Math.min(150, value + 10))}><Plus size={13} /></button></div></div><div className="atelier-paper-scroll"><article className="atelier-cover" style={{ width: `${zoom}%` }}><Image className="atelier-cover-logo" src="/branding/hoax1g-studios-wordmark.png" alt="HOAX1G.DEV STUDIOS" width={2048} height={682} /><p className="atelier-eyebrow">P R O P O S A L</p><h1>{draft.title}</h1><p className="atelier-cover-summary">{draft.summary}</p><div className="atelier-prepared"><div><small>PREPARED FOR</small><strong>{draft.recipient}</strong></div><div><small>PREPARED BY</small><strong>HOAX1G.DEV STUDIOS</strong></div></div><p className="atelier-cover-footer">Draft · not yet saved or approved</p></article></div></section>
      <aside className="atelier-details"><h2>Proposal details</h2><section><h3><UserRound size={14} />Recipient</h3><strong>{draft.recipient}</strong><p>Select the recipient in the proposal editor.</p></section><section><h3><Layers size={14} />Capability kit</h3><p>Attach real documents and case studies after saving your proposal.</p><Link href="/app/kits">Manage capability kits →</Link></section><section><h3>Approval state</h3><span className="atelier-status">Draft — review required</span><p>Save a proposal before an Owner or Admin reviews and approves its current version.</p></section><button type="button" className="atelier-primary" onClick={() => setEditing(true)}>Review proposal <ArrowRight size={15} /></button><details><summary>Saved proposals</summary>{details}</details></aside>
    </div>}
    <div ref={container} onInput={syncDraft} onChange={syncDraft} className="atelier-editor" hidden={!editing || tab !== "Content"}><div className="atelier-editor-heading"><h2>{canWrite ? "Edit proposal content" : "Proposal access"}</h2><button type="button" className="atelier-button" onClick={() => { syncDraft(); setEditing(false); }}>Back to preview</button></div>{editor}</div>
  </main>;
}
