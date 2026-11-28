import "server-only";
import { recentActivity } from "@/server/agents";
import { proposalTasks } from "@/server/proposals";
import { ANSWERED_TAG } from "@/lib/proposals";
import { aiEnabled } from "@/server/ai";
import { eventsBetween } from "@/server/calendar";
import { crmOverview, crmUrl } from "@/server/crm";
import { githubInbox } from "@/server/github-inbox";
import { listGoals } from "@/server/goals";
import { groupAgenda } from "@/server/home";
import { liveOps } from "@/server/ops-live";
import { availabilitySnapshot } from "@/lib/ops-freshness";
import { listProjects } from "@/server/projects";
import { getSettings } from "@/server/settings";
import { homeTasks, listTasks, taskCounts } from "@/server/tasks";
import { greeting } from "@/lib/greeting";
import { localHour, shiftDate, today, zonedToUtc } from "@/lib/dates";

const DAY = 86_400_000;

/** Início da Empresa: o que espera Antonio, a operação, o CRM e o trabalho dos agentes. */
export async function loadEmpresaLocal() {
  const t = today();
  const now = new Date();
  const settingsPromise = getSettings();
  const [settings, live, asksAll, activity, tasks, counts, due, projects, goals, events] = await Promise.all([
    settingsPromise,
    liveOps(),
    proposalTasks(),
    recentActivity(8),
    homeTasks(7, "empresa"),
    taskCounts("empresa"),
    listTasks({ view: "hoje", scope: "empresa", limit: 20 }),
    listProjects(false, "empresa"),
    listGoals("ativa"),
    settingsPromise.then(({ empresaWidgets }) => (
      empresaWidgets.hidden.includes("agenda") ? [] : eventsBetween(zonedToUtc(t), zonedToUtc(shiftDate(t, 8)), { confirmedAppointmentsOnly: true })
    )),
  ]);

  const asks = asksAll.filter((x) => x.status !== "done" && x.scope === "empresa" && !x.tags.includes(ANSWERED_TAG));
  const proposalReplies = asksAll.filter(x => x.tags.includes(ANSWERED_TAG)).map(({ id, notes, tags, status }) => ({ id, notes, tags, status }));
  const askIds = new Set(asks.map((task) => task.id));
  const waitingDue = due.filter((task) => !askIds.has(task.id) && !task.tags.includes(ANSWERED_TAG));
  const snapshot = availabilitySnapshot(live.status, live.monitors, live.generatedAt);
  const down = snapshot.down;
  const failures = live.events.filter((e) => e.kind === "workflow_error" && now.getTime() - e.createdAt.getTime() < DAY);
  const incidents = live.events.filter((e) => ["site_down", "workflow_error", "domain_alert", "monitor_silent"].includes(e.kind) && (!e.resolvedAt || now.getTime() - e.createdAt.getTime() < 7 * DAY));
  const domains = live.domains.filter((d) => d.expiresAt || d.error).map((d) => ({ ...d, days: d.expiresAt ? Math.ceil((d.expiresAt.getTime() - now.getTime()) / DAY) : null }));
  const soon = domains.filter((d) => d.expiresAt && d.expiresAt.getTime() - now.getTime() < 45 * DAY);
  const silent = live.monitors.filter((m) => m.silent);
  const overdue = [...asks, ...waitingDue].filter((item) => item.dueDate && item.dueDate < t).length;
  const waiting = asks.length + waitingDue.length;

  let subtitle: { text: string; tone?: "warning" };
  if (down.length) subtitle = { text: `⚠ Fora do ar: ${down.map((d) => d.name).join(", ")}`, tone: "warning" };
  else if (silent.length) subtitle = { text: `⚠ Monitor em silêncio: ${silent.map((m) => m.label).join(", ")}`, tone: "warning" };
  else if (snapshot.stale.length) subtitle = { text: `⚠ ${snapshot.stale.length} endereço(s) sem verificação recente`, tone: "warning" };
  else if (waiting) subtitle = { text: `${waiting} ${waiting === 1 ? "pendência interna" : "pendências internas"}${overdue ? ` · ${overdue} em atraso` : ""}` };
  else if (snapshot.current.length) subtitle = { text: `Tudo no ar · ${snapshot.current.length} endereços monitorados` };
  else subtitle = { text: `${counts.open} tarefas abertas na empresa` };

  const empresaProjects = projects.filter((p) => p.area === "empresa");

  return {
    settings,
    title: greeting(settings.name, localHour(), t),
    subtitle,
    today: t,
    asks,
    proposalReplies,
    due: waitingDue,
    crmTasksUrl: crmUrl("/tasks"),
    tasks,
    counts,
    activity,
    ops: { total: snapshot.current.length, down, stale: snapshot.stale.length, failures, soon, monitors: live.monitors, silent },
    incidents,
    domains,
    projects: empresaProjects,
    goals: goals.filter((g) => g.area === "empresa"),
    agenda: groupAgenda(events, now, t),
    aiEnabled: aiEnabled(),
  };
}

/** Full snapshot for callers that need all sources; the UI streams providers independently. */
export async function loadEmpresa() {
  const [local, gh, crm] = await Promise.all([loadEmpresaLocal(), githubInbox(), crmOverview()]);
  return { ...local, gh, crm, crmMine: crm.configured && crm.ok ? crm.mine.filter((x) => x.prazo && x.prazo <= local.today) : [] };
}

export type EmpresaData = Awaited<ReturnType<typeof loadEmpresa>>;
