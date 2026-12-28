import { expect,it } from "vitest";
import { parseAgentRegistry } from "@/lib/agent-registry";
it("lê tabelas por VPS, status das notas, perfis sem links e ignora histórico",()=>{
 const fixture=`# Registro
## VPS-01
| Plataforma | Agente | Função |
|--|--|--|
| Hermes | [[Agente - Hermes EasyPanel]] | Diretor |
## VPS-02
| Plataforma | Agente | Função |
|--|--|--|
| OpenBot | [[Agente - Ari]] | Coordenação |
| Rakazo | Chief e Dez | Perfis |
## VPS-03
| Plataforma | Agente | Função documentada |
|--|--|--|
| Hermes | [[Agente - Hermes Bia]] | Atendimento |
## Histórico
| Agente | Função |
|--|--|
| Tom | Legado |`;
 const result=parseAgentRegistry(fixture,p=>({path:p+".md",status:p.includes("Bia")?"em-treinamento":"ativo"}));
 expect(result.map(r=>r.name)).toEqual(["Hermes EasyPanel","Ari","Chief e Dez","Hermes Bia"]);
 expect(result[0]).toMatchObject({area:"Hermes · VPS-01",role:"Diretor",status:"ativo"});
 expect(result[2]).toMatchObject({path:null,status:""});
 expect(result[3]).toMatchObject({area:"Hermes · VPS-03",role:"Atendimento",status:"em-treinamento"});
});
