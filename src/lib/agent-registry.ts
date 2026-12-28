import { firstWikiTarget, parseTables, plainText, type MdTable } from "./md-tables";
import { normalize } from "./text";
type NoteLink = { path: string | null; status: string };
function col(t: MdTable, name: string) { return t.headers.findIndex(h => normalize(h).startsWith(name)); }
/** Read current VPS/platform tables and older single-table registry. Unlinked combined profiles stay as documented. */
export function parseAgentRegistry(body: string, resolve: (target: string) => NoteLink) {
 return parseTables(body).flatMap(t => {
  const a=col(t,"agente"), ar=col(t,"area"), f=col(t,"funcao"), s=col(t,"status"), p=col(t,"plataforma");
  if(a<0 || f<0 || t.headings.some(h => /hist[oó]rico|arquivado/i.test(h))) return [];
  const heading=t.headings.find(h=>/^VPS-/i.test(h)) ?? "";
  return t.rows.flatMap(r=>{
   const target=firstWikiTarget(r[a]??"");
   const note=target ? resolve(target) : {path:null,status:""};
   const text=plainText(r[a]??"");
   const name=text.replace(/\p{Extended_Pictographic}|️/gu,"").replace(/^Agente\s*-\s*/,"").trim();
   if(!name) return [];
   return [{name,emoji:/\p{Extended_Pictographic}/u.exec(text)?.[0]??"🤖",area:plainText(r[ar]??"") || [plainText(r[p]??""),heading].filter(Boolean).join(" · "),role:plainText(r[f]??""),status:note.status || plainText(r[s]??""),path:note.path}];
  });
 });
}
