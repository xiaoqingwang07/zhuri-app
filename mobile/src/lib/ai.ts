import { hasAIConsent } from "./aiConsent";
import { APP_TOKEN, WORKER_URL } from "./config";
import { addDays, todayStr } from "./dates";
import { buildFallbackGoalAnalysis, enrichTaskWithDomainContext } from "./domainCoach";
import { getDeviceId } from "./device";
import { reportError } from "./errorReport";
import {
  DEFAULT_GOAL_PROFILE,
  DayTask,
  DurationSuggestion,
  Goal,
  GoalAnalysis,
  GoalProfile,
  PersonaId,
} from "./types";
import { generateDefaultTasks, missedDays } from "./store";

export { getDeviceId };

/**
 * 两段式生成（诊断 + 拆解）实测 50–65 秒，长周期计划更久。
 * 超时必须明显高于这个区间，否则会在临界点随机降级到本地模板。
 * 短请求（督促文案等）用 SHORT_TIMEOUT_MS。
 */
const TIMEOUT_MS = 150000;
const SHORT_TIMEOUT_MS = 30000;

async function callWorker<T>(
  path: string,
  body: unknown,
  timeoutMs: number = TIMEOUT_MS
): Promise<T> {
  // 唯一的出口：没有同意就一个字节都不发给第三方 AI
  if (!hasAIConsent()) throw new Error("未同意使用 AI");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${WORKER_URL}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-device-id": getDeviceId(),
        "x-app-token": APP_TOKEN,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      if (response.status === 429) {
        throw new Error("今日 AI 次数已达上限，明天再来或升级 Plus");
      }
      if (response.status === 401) {
        throw new Error("AI 服务鉴权失败，请更新应用后重试");
      }
      throw new Error(`AI 服务出错 (${response.status}): ${text.slice(0, 200)}`);
    }
    // 长耗时端点走保活流：状态码在开流时就定了，真正的失败在 body 的 error 字段里
    const data = (await response.json()) as T & { error?: string };
    if (data && typeof data === "object" && data.error) {
      throw new Error(String(data.error));
    }
    return data as T;
  } finally {
    clearTimeout(timer);
  }
}

function parseTaskArray(data: any): any[] {
  if (Array.isArray(data)) return data;
  if (data?.tasks) return data.tasks;
  if (data?.days) return data.days;
  return [];
}

function sanitizeList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return fallback;
  const list = value
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .slice(0, 5);
  return list.length > 0 ? list : fallback;
}

function parseGoalAnalysis(
  data: any,
  goal: string,
  profile: GoalProfile = DEFAULT_GOAL_PROFILE
): GoalAnalysis {
  const fallback = buildFallbackGoalAnalysis(goal, profile);
  const raw = data?.analysis || {};
  return {
    domain: String(raw.domain || fallback.domain),
    subject: String(raw.subject || fallback.subject),
    expertiseAngle: String(raw.expertiseAngle || fallback.expertiseAngle),
    successCriteria: sanitizeList(raw.successCriteria, fallback.successCriteria),
    keyMilestones: sanitizeList(raw.keyMilestones, fallback.keyMilestones),
    riskFactors: sanitizeList(raw.riskFactors, fallback.riskFactors),
    coachStrategy: String(raw.coachStrategy || fallback.coachStrategy),
    domainKey: raw.domainKey ? String(raw.domainKey) : undefined,
    feasibilityNote: raw.feasibilityNote ? String(raw.feasibilityNote) : undefined,
    riskLevel: raw.riskLevel || undefined,
    riskNote: raw.riskNote ? String(raw.riskNote) : undefined,
    disclaimer: raw.disclaimer ? String(raw.disclaimer) : undefined,
  };
}

function mapToDayTask(
  t: any,
  index: number,
  startDate: string,
  profile: GoalProfile = DEFAULT_GOAL_PROFILE
): DayTask {
  const duration = Number(t.durationMinutes || t.duration || t.minutes || profile.dailyMinutes);
  const difficulty = ["easy", "normal", "hard"].includes(t.difficulty)
    ? t.difficulty
    : index < 2
      ? "easy"
      : "normal";
  return {
    day: t.day || index + 1,
    date: addDays(startDate, index),
    task: t.task || t.content || "推进目标进度",
    pages: t.pages || "",
    type: t.type || "practice",
    completed: false,
    durationMinutes: Math.max(8, Math.min(180, duration)),
    difficulty,
    minimumTask: t.minimumTask || t.minimum || "先做 10 分钟，保住节奏",
    challengeTask: t.challengeTask || t.challenge || t.task || t.content || "推进目标进度",
    focus: t.focus,
    rationale: t.rationale,
    successCheck: t.successCheck,
    coachTip: t.coachTip,
    energy: t.energy || (difficulty === "hard" ? "push" : difficulty === "easy" ? "light" : "steady"),
  };
}

export interface PlanQualityMeta {
  twoStage?: boolean;
  domainKey?: string;
  knownSubject?: boolean;
  retried?: boolean;
  quality?: {
    specificRate: number;
    genericCount: number;
    duplicateCount: number;
    pass: boolean;
  };
}

export interface PlanGenerationResult {
  tasks: DayTask[];
  usedAI: boolean;
  analysis: GoalAnalysis;
  meta?: PlanQualityMeta;
}

/** AI 拆解目标为每日任务；失败抛错由调用方降级到本地模板 */
export async function generateTasksWithAI(
  goal: string,
  totalDays: number,
  profile: GoalProfile = DEFAULT_GOAL_PROFILE,
  persona?: PersonaId
): Promise<PlanGenerationResult> {
  const start = todayStr();
  const data = await callWorker<any>("/", { goal, totalDays, profile, persona });
  const analysis = parseGoalAnalysis(data, goal, profile);
  const tasks = parseTaskArray(data).map((t, i) =>
    enrichTaskWithDomainContext(goal, mapToDayTask(t, i, start, profile), i, totalDays, profile, analysis)
  );
  if (tasks.length === 0) throw new Error("AI 返回了空计划");
  return { tasks, usedAI: true, analysis, meta: data?.meta };
}

/**
 * 只做诊断，约 20 秒返回。
 * 拆出来是为了让用户先看到「陪练怎么理解这个目标」，而不是对着加载动画干等一分钟 ——
 * 完整生成要 60 秒，那是首次使用最陡的流失点。
 */
export async function diagnoseGoal(
  goal: string,
  totalDays: number,
  profile: GoalProfile = DEFAULT_GOAL_PROFILE
): Promise<GoalAnalysis> {
  const data = await callWorker<any>("/diagnose", { goal, totalDays, profile }, 90000);
  return parseGoalAnalysis(data, goal, profile);
}

/** 拿着已有诊断拆解每一天 */
export async function planFromDiagnosis(
  goal: string,
  totalDays: number,
  profile: GoalProfile = DEFAULT_GOAL_PROFILE,
  persona: PersonaId | undefined,
  analysis: GoalAnalysis
): Promise<PlanGenerationResult> {
  const start = todayStr();
  const data = await callWorker<any>("/plan", {
    goal,
    totalDays,
    profile,
    persona,
    analysis,
  });
  const merged = parseGoalAnalysis({ analysis: data?.analysis || analysis }, goal, profile);
  const tasks = parseTaskArray(data).map((t, i) =>
    enrichTaskWithDomainContext(goal, mapToDayTask(t, i, start, profile), i, totalDays, profile, merged)
  );
  if (tasks.length === 0) throw new Error("AI 返回了空计划");
  return { tasks, usedAI: true, analysis: merged, meta: data?.meta };
}

/** AI 拆解，最终失败时降级为本地模板 */
export async function generateTasksWithFallback(
  goal: string,
  totalDays: number,
  profile: GoalProfile = DEFAULT_GOAL_PROFILE,
  persona?: PersonaId
): Promise<PlanGenerationResult> {
  const local = (): PlanGenerationResult => ({
    tasks: generateDefaultTasks(totalDays, goal, profile),
    usedAI: false,
    analysis: buildFallbackGoalAnalysis(goal, profile),
  });
  // 用户自己选了不用 AI，不算事故，不上报
  if (!hasAIConsent()) return local();
  try {
    return await generateTasksWithAI(goal, totalDays, profile, persona);
  } catch (err) {
    // 降级到本地模板意味着用户拿到的是通才计划，这是产品质量事故，必须能被看见
    void reportError(err, `plan_fallback_${totalDays}d`);
    return local();
  }
}

/** 让陪练判断这个目标该给多少天 */
export async function suggestDuration(
  goal: string,
  profile: GoalProfile = DEFAULT_GOAL_PROFILE
): Promise<DurationSuggestion> {
  const data = await callWorker<any>("/suggest-duration", { goal, profile }, 60000);
  const options = Array.isArray(data?.options) ? data.options : [];
  return {
    recommendedDays: Number(data?.recommendedDays) || 21,
    reason: String(data?.reason || ""),
    options: options.map((o: any) => ({
      days: Number(o?.days) || 21,
      label: String(o?.label || ""),
      desc: String(o?.desc || ""),
    })),
    warning: String(data?.warning || ""),
  };
}

export interface AdjustResult {
  tasks: DayTask[];
  message: string;
}

/**
 * relaxed/steady/sprint 是落后后的救援节奏；
 * upgrade/lighten 是正常推进中根据真实反馈做的强度校准（由 paceSignal 触发）。
 */
export type RescueMode = "relaxed" | "steady" | "sprint" | "upgrade" | "lighten";

/**
 * 杀手锏：AI 动态调整。
 * 把「已完成的保留 + 未完成的重排到从今天开始的剩余天数里」。
 */
export async function adjustPlanWithAI(
  goal: Goal,
  mode: RescueMode = "steady",
  persona?: PersonaId
): Promise<AdjustResult> {
  const completed = goal.tasks.filter((t) => t.completed);
  const remaining = goal.tasks.filter((t) => !t.completed);
  const today = todayStr();
  const missed = missedDays(goal);
  const extension = mode === "relaxed" ? Math.min(3, Math.max(1, missed)) : 0;
  const compression = mode === "sprint" ? Math.min(3, Math.max(1, missed)) : 0;
  // 强度校准不改变总天数，只改变每天的量
  const remainingDays = Math.max(1, remaining.length + extension - compression);

  const recentFeedback = completed
    .filter((t) => t.feedbackDifficulty || t.blocker || t.adjustmentPreference)
    .slice(-5)
    .map((t) => ({
      day: t.day,
      difficulty: t.feedbackDifficulty,
      actualMinutes: t.actualMinutes,
      blocker: t.blocker,
      preference: t.adjustmentPreference,
      task: t.task,
    }));

  const data = await callWorker<any>("/adjust", {
    goal: goal.name,
    totalDays: goal.totalDays,
    profile: goal.profile || DEFAULT_GOAL_PROFILE,
    rescueMode: mode,
    missedCount: missed,
    completedCount: completed.length,
    remainingTasks: remaining.map((t) => ({
      task: t.task,
      pages: t.pages,
      type: t.type,
      difficulty: t.difficulty,
      durationMinutes: t.durationMinutes,
    })),
    remainingDays,
    recentFeedback,
    persona,
    analysis: goal.analysis,
  });

  const rawTasks = parseTaskArray(data);
  if (rawTasks.length === 0) throw new Error("AI 调整失败");

  // 已完成任务保持原样，新任务从今天开始按天排列
  const newTasks: DayTask[] = rawTasks.map((t: any, i: number) => ({
    day: completed.length + i + 1,
    date: addDays(today, i),
    task: t.task || "推进目标进度",
    pages: t.pages || "",
    type: t.type || "practice",
    completed: false,
    durationMinutes: Number(t.durationMinutes || goal.profile?.dailyMinutes || 30),
    difficulty: ["easy", "normal", "hard"].includes(t.difficulty) ? t.difficulty : "normal",
    minimumTask: t.minimumTask || "先做 10 分钟，把节奏接回来",
    challengeTask: t.challengeTask || t.task || "推进目标进度",
    energy: t.energy || "steady",
    rescueNote: t.rescueNote,
    focus: t.focus,
    rationale: t.rationale,
    successCheck: t.successCheck,
    coachTip: t.coachTip,
  }));

  const merged = [
    ...completed.map((t, i) => ({ ...t, day: i + 1 })),
    ...newTasks,
  ];

  return {
    tasks: merged,
    message: data.message || "已根据你的进度重新编排了剩余计划，从今天轻装上阵。",
  };
}

/** AI 督促文案（按人格 + 进度上下文生成），失败时返回本地兜底文案 */
export async function generateCoachMessage(
  persona: PersonaId,
  context: {
    goalName: string;
    streak: number;
    completionRate: number;
    missedCount: number;
    daysLeft: number;
    todayTask: string;
  }
): Promise<string> {
  try {
    const data = await callWorker<{ message: string }>(
      "/coach",
      { persona, ...context },
      SHORT_TIMEOUT_MS
    );
    if (data.message) return data.message;
    throw new Error("empty");
  } catch {
    return fallbackCoachMessage(persona, context.goalName);
  }
}

export function fallbackCoachMessage(persona: PersonaId, goalName: string): string {
  switch (persona) {
    case "strict":
      return `「${goalName}」还没打卡，别给自己找借口，现在就去完成。`;
    case "rational":
      return `提醒：「${goalName}」今日任务尚未完成，保持连续记录可显著提升达成率。`;
    default:
      return `今天的「${goalName}」还差一步就完成啦，花几分钟搞定它吧 🌟`;
  }
}

export interface WeeklyReview {
  summary: string;
  highlights: string[];
  suggestions: string[];
}

/** 每周 AI 复盘 */
export async function generateWeeklyReview(
  goals: Goal[],
  persona?: PersonaId
): Promise<WeeklyReview> {
  const today = todayStr();
  const weekAgo = addDays(today, -7);
  const stats = goals.map((g) => {
    const weekTasks = g.tasks.filter((t) => t.date >= weekAgo && t.date <= today);
    return {
      name: g.name,
      weekCompleted: weekTasks.filter((t) => t.completed).length,
      weekTotal: weekTasks.length,
      streak: g.streak,
      totalRate: Math.round(
        (g.tasks.filter((t) => t.completed).length / g.tasks.length) * 100
      ),
    };
  });

  const data = await callWorker<WeeklyReview>("/review", { stats, persona });
  if (!data.summary) throw new Error("AI 复盘失败");
  return {
    summary: data.summary,
    highlights: data.highlights || [],
    suggestions: data.suggestions || [],
  };
}
