// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { HermesIntegration } from "@/components/agents/hermes-integration";
import { checkHermesReadiness, setHermesWorkEnabled, sendHermes } from "@/app/actions/hermes";
vi.mock("@/app/actions/hermes",()=>({sendHermes:vi.fn(),checkHermes:vi.fn(),checkHermesReadiness:vi.fn(),setHermesWorkEnabled:vi.fn()}));
vi.mock("sonner",()=>({toast:Object.assign(vi.fn(),{error:vi.fn()})}));
vi.mock("@/components/ui/dialog",()=>({Dialog:({open,children}:{open:boolean;children:React.ReactNode})=>open?children:null,DialogContent:({children}:{children:React.ReactNode})=>React.createElement("section",null,children)}));
it("distingue análise de trabalho; só habilita após teste e ação explícita",async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
 const host=document.createElement("div");document.body.append(host);const root=createRoot(host);
 const button=(name:string)=>[...host.querySelectorAll("button")].find(b=>b.textContent?.trim()===name);
 vi.mocked(checkHermesReadiness).mockResolvedValue({gateEnabled:false,envBlocked:false,receiver:"ready",ready:false});
 vi.mocked(setHermesWorkEnabled).mockResolvedValue({ok:true,enabled:true});
 try {
  await act(async()=>root.render(React.createElement(HermesIntegration,{config:{enabled:true,endpointConfigured:true,secretConfigured:true,taskDispatchEnabled:false},initial:[],variant:"action"})));
  expect(button("Análise")).toBeTruthy();expect(button("Mensagem")).toBeFalsy();
  await act(async()=>button("Conexão")!.click());
  expect(button("Ativar encaminhamento")).toBeFalsy();
  await act(async()=>button("Testar conexão")!.click());
  expect(button("Ativar encaminhamento")).toBeTruthy();expect(setHermesWorkEnabled).not.toHaveBeenCalled();
  await act(async()=>button("Ativar encaminhamento")!.click());
  expect(setHermesWorkEnabled).toHaveBeenCalledExactlyOnceWith(true);expect(button("Mensagem")).toBeTruthy();
  expect(sendHermes).not.toHaveBeenCalled();
 } finally {await act(async()=>root.unmount());host.remove();}
});

it("não habilita se receptor incompatível ou bloqueado pelo operador",async()=>{
 Object.assign(globalThis,{IS_REACT_ACT_ENVIRONMENT:true});
 const host=document.createElement("div");document.body.append(host);const root=createRoot(host);
 const button=(name:string)=>[...host.querySelectorAll("button")].find(b=>b.textContent?.trim()===name);
 vi.mocked(setHermesWorkEnabled).mockClear();
 try {
  await act(async()=>root.render(React.createElement(HermesIntegration,{config:{enabled:true,endpointConfigured:true,secretConfigured:true,taskDispatchEnabled:false},initial:[],variant:"action"})));
  await act(async()=>button("Conexão")!.click());
  for(const probe of [{gateEnabled:false,envBlocked:false,receiver:"incompatible" as const,ready:false},{gateEnabled:false,envBlocked:true,receiver:"ready" as const,ready:false}]) {
   vi.mocked(checkHermesReadiness).mockResolvedValue(probe);
   await act(async()=>button("Testar conexão")!.click());
   expect(button("Ativar encaminhamento")).toBeFalsy();
  }
  expect(setHermesWorkEnabled).not.toHaveBeenCalled();
 } finally {await act(async()=>root.unmount());host.remove();}
});
