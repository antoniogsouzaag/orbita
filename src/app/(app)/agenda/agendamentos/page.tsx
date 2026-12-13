import * as React from "react";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { PageHeader } from "@/components/ui/card";
import { AppointmentReview } from "@/components/agenda/appointment-review";
import { requireAuth } from "@/lib/auth";
import { ownerAppointments } from "@/server/appointments";
import { crmUrl } from "@/server/crm";
export const metadata={title:"Agendamentos Maia"};
export const dynamic="force-dynamic";
export default async function Page({searchParams}: {searchParams?:Promise<{id?:string}>} = {}) {
 await requireAuth();
 const {id}=await (searchParams??Promise.resolve({id:undefined}));
 const rows=await ownerAppointments(id);
 const items=rows.map(a=>({...a,startAt:a.startAt.toISOString(),endAt:a.endAt.toISOString(),history:a.history.map(h=>({version:h.version,actor:h.actor,operation:h.operation,createdAt:h.createdAt.toISOString()}))}));
 return <div className="mx-auto max-w-4xl px-4 sm:px-6"><PageHeader icon={<CalendarDays/>} title="Agendamentos Maia" description="Acompanhe as reuniões e confirme as visitas presenciais." actions={<Link href="/agenda">Voltar à agenda</Link>}/><p className="mb-4 text-muted">Reuniões remotas entram confirmadas. Visitas em Rio Verde ficam reservadas enquanto aguardam sua aprovação. Combine os detalhes da visita ou envie o link da reunião diretamente ao cliente.</p><AppointmentReview items={items} crmBase={crmUrl()}/></div>;
}
