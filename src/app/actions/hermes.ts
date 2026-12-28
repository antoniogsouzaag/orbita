"use server";
import { dispatchWork, type WorkInput, hermesReadiness, configureHermesWork, HermesWorkRefusal } from "@/server/hermes-work";
import { requireAuth } from "@/lib/auth";
import { dispatchMaintenance, type MaintenanceInput } from "@/server/hermes-maintenance";
import { dispatchHermes, readHermesResult } from "@/server/hermes";
export async function sendHermes(input: Parameters<typeof dispatchHermes>[0]) { await requireAuth(); if(input.action === "maintenance.execute") throw new Error("Use o fluxo de manutenção com UUID persistente."); return dispatchHermes(input); }
export async function executeMaintenance(input: MaintenanceInput) { await requireAuth(); return dispatchMaintenance(input); }
export async function executeWork(input: WorkInput) { await requireAuth(); return dispatchWork({ kind: "ui", id: "owner", name: "Antonio", scopes: ["admin"] }, input); }
export async function checkHermes(id: string) { await requireAuth(); return readHermesResult(id); }

export async function checkHermesReadiness() { await requireAuth(); return hermesReadiness(); }
export async function setHermesWorkEnabled(enabled: boolean) {
 await requireAuth();
 if (typeof enabled !== "boolean") return {ok:false as const,message:"Informe ativação booleana."};
 try { return { ok:true as const, ...(await configureHermesWork({kind:"ui",id:"owner",name:"Antonio",scopes:["admin"]},enabled)) }; }
 catch (error) { return {ok:false as const, message:error instanceof HermesWorkRefusal ? error.message : "Não foi possível alterar a ativação. Confira o estado."}; }
}
