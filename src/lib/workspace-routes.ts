export const HOME_PATHS = {
  pessoal: "/pessoal",
  empresa: "/empresa",
} as const;

export const DEFAULT_SPACE = "empresa";

export function loginDestination(next = "/"): string {
  const home = HOME_PATHS[DEFAULT_SPACE];
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return home;
  return /^\/(?:[?#]|$)/.test(next) ? `${home}${next.slice(1)}` : next;
}
