import { expect,it,vi } from "vitest";
import { setHermesWorkEnabled } from "@/app/actions/hermes";
import { configureHermesWork } from "@/server/hermes-work";
import { requireAuth } from "@/lib/auth";
vi.mock("@/lib/auth",()=>({requireAuth:vi.fn()}));
vi.mock("@/server/hermes-work",()=>({configureHermesWork:vi.fn(),dispatchWork:vi.fn(),hermesReadiness:vi.fn(),HermesWorkRefusal:class extends Error{}}));
it("valida ativo booleano na fronteira do proprietário e não altera gate inválido",async()=>{
 await expect(setHermesWorkEnabled("false" as never)).resolves.toMatchObject({ok:false});
 expect(requireAuth).toHaveBeenCalled();
 expect(configureHermesWork).not.toHaveBeenCalled();
});
