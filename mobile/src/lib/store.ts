import * as Crypto from "expo-crypto";
import { addDays, todayStr } from "./dates";
import {
  buildDomainTaskDraft,
  buildFallbackGoalAnalysis,
  enrichTaskWithDomainContext,
} from "./domainCoach";
import { BADGES, CheckInFeedback, DEFAULT_GOAL_PROFILE, DayTask, Goal, GoalAnalysis, GoalProfile } from "./types";

export function createInitialGoal(
  name: string,
  description: string,
  totalDays: number,
  tasks: DayTask[],
  profile: GoalProfile = DEFAULT_GOAL_PROFILE,
  analysis?: GoalAnalysis
): Goal {
  const now = new Date().toISOString();
  return {
    id: Crypto.randomUUID(),
    name,
    description,
    totalDays,
    startDate: todayStr(),
    tasks,
    currentDay: 1,
    streak: 0,
    longestStreak: 0,
    reviveCards: 1,
    badges: BADGES.map((b) => ({ ...b })),
    status: "active",
    createdAt: now,
    profile,
    analysis,
    adjustCount: 0,
  };
}

/** 按日历日计算连续打卡：从今天（若今日未完成则从昨天）往回数 */
function calcStreak(tasks: DayTask[]): number {
  const completedDates = new Set(
    tasks.filter((t) => t.completed).map((t) => t.date)
  );
  if (completedDates.size === 0) return 0;

  const today = todayStr();
  let cursor = completedDates.has(today) ? today : addDays(today, -1);
  let streak = 0;
  while (completedDates.has(cursor)) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

function unlockBadges(goal: Goal, streak: number): Goal["badges"] {
  return goal.badges.map((badge) => {
    if (!badge.unlockedAt && streak >= badge.daysRequired) {
      return { ...badge, unlockedAt: new Date().toISOString() };
    }
    return badge;
  });
}

export interface CheckInResult {
  goal: Goal;
  newBadges: Goal["badges"];
  justCompleted: boolean;
  /** 完成整个目标时比原计划提前的天数（仅 justCompleted 时有意义） */
  aheadDays: number;
}

/**
 * 完成整个目标时，比原计划提前了多少天。
 * 用最后一个任务的计划日期和今天比 —— 用户超额推进时会提前把任务做完，
 * 这个时刻值得被看见，而不是静悄悄地把状态改成 completed。
 */
function daysAheadOfPlan(tasks: DayTask[]): number {
  if (tasks.length === 0) return 0;
  const lastPlanned = tasks.reduce(
    (max, t) => (t.date > max ? t.date : max),
    tasks[0].date
  );
  const today = todayStr();
  if (lastPlanned <= today) return 0;
  const diff = Math.round(
    (new Date(`${lastPlanned}T00:00:00`).getTime() -
      new Date(`${today}T00:00:00`).getTime()) /
      86400000
  );
  return Math.max(0, diff);
}

export function checkIn(
  goal: Goal,
  dayIndex: number,
  feedback?: CheckInFeedback
): CheckInResult {
  const updatedTasks = [...goal.tasks];
  updatedTasks[dayIndex] = {
    ...updatedTasks[dayIndex],
    completed: true,
    completedAt: new Date().toISOString(),
    actualMinutes: feedback?.actualMinutes,
    feedbackDifficulty: feedback?.difficulty,
    blocker: feedback?.blocker,
    adjustmentPreference: feedback?.adjustmentPreference,
    feedbackAt: feedback ? new Date().toISOString() : undefined,
    challengeCompleted: feedback?.challengeCompleted,
    proofUri: feedback?.proofUri ?? updatedTasks[dayIndex].proofUri,
  };

  const streak = calcStreak(updatedTasks);
  const badges = unlockBadges(goal, streak);
  const newBadges = badges.filter(
    (b, i) => b.unlockedAt && !goal.badges[i].unlockedAt
  );

  const longestStreak = Math.max(goal.longestStreak, streak);

  // 每连续 30 天奖励一张复活卡
  const bonusCards =
    Math.floor(streak / 30) - Math.floor(goal.streak / 30);
  const reviveCards = Math.max(goal.reviveCards, 0) + Math.max(0, bonusCards);

  const firstIncomplete = updatedTasks.findIndex((t) => !t.completed);
  const currentDay =
    firstIncomplete === -1 ? goal.totalDays : firstIncomplete + 1;

  const allCompleted = updatedTasks.every((t) => t.completed);
  const status: Goal["status"] = allCompleted ? "completed" : "active";
  const justCompleted = allCompleted && goal.status !== "completed";
  const aheadDays = justCompleted ? daysAheadOfPlan(updatedTasks) : 0;

  return {
    goal: {
      ...goal,
      tasks: updatedTasks,
      streak,
      longestStreak,
      reviveCards,
      badges,
      currentDay,
      status,
      completedAt: allCompleted ? new Date().toISOString() : goal.completedAt,
      completedAheadDays: justCompleted ? aheadDays : goal.completedAheadDays,
    },
    newBadges,
    justCompleted,
    aheadDays,
  };
}

/** 用复活卡补救最早一个错过的日子 */
export function useReviveCard(goal: Goal): Goal | null {
  if (goal.reviveCards <= 0) return null;
  const today = todayStr();
  const missedIndex = goal.tasks.findIndex(
    (t) => !t.completed && t.date < today
  );
  if (missedIndex === -1) return null;

  const updatedTasks = [...goal.tasks];
  updatedTasks[missedIndex] = {
    ...updatedTasks[missedIndex],
    completed: true,
    completedAt: new Date().toISOString(),
    revived: true,
  };

  const streak = calcStreak(updatedTasks);
  const longestStreak = Math.max(goal.longestStreak, streak);
  const badges = unlockBadges(goal, streak);

  return {
    ...goal,
    tasks: updatedTasks,
    streak,
    longestStreak,
    badges,
    reviveCards: goal.reviveCards - 1,
    status: updatedTasks.every((t) => t.completed) ? "completed" : goal.status,
  };
}

/** 严格匹配「今天」日期的任务；没有则返回 -1（勿与补作业混淆） */
export function todayTaskIndex(goal: Goal): number {
  const today = todayStr();
  return goal.tasks.findIndex((t) => t.date === today);
}

/** 最早一个未完成任务（用于补作业 / 无今日槽位时） */
export function nextIncompleteTaskIndex(goal: Goal): number {
  return goal.tasks.findIndex((t) => !t.completed);
}

/** 错过的天数（日期已过但未完成） */
export function missedDays(goal: Goal): number {
  const today = todayStr();
  return goal.tasks.filter((t) => !t.completed && t.date < today).length;
}

/** 完成率 0-1 */
export function completionRate(goal: Goal): number {
  if (goal.tasks.length === 0) return 0;
  return goal.tasks.filter((t) => t.completed).length / goal.tasks.length;
}

/** AI 失败时的本地降级任务生成（从 Web 版移植） */
export function generateDefaultTasks(
  totalDays: number,
  goalName: string,
  profile: GoalProfile = DEFAULT_GOAL_PROFILE
): DayTask[] {
  const tasks: DayTask[] = [];
  const analysis = buildFallbackGoalAnalysis(goalName, profile);

  const durationBase =
    profile.pace === "gentle"
      ? Math.max(10, Math.round(profile.dailyMinutes * 0.75))
      : profile.pace === "ambitious"
        ? Math.round(profile.dailyMinutes * 1.15)
        : profile.dailyMinutes;

  const getDifficulty = (progress: number): DayTask["difficulty"] => {
    if (profile.pace === "gentle") return progress < 0.65 ? "easy" : "normal";
    if (profile.pace === "ambitious") return progress < 0.25 ? "normal" : "hard";
    return progress < 0.2 ? "easy" : progress > 0.75 ? "hard" : "normal";
  };

  const start = todayStr();
  for (let i = 0; i < totalDays; i++) {
    const progress = i / totalDays;
    const draft = buildDomainTaskDraft(goalName, i, totalDays);
    const dayTask: DayTask = {
      day: i + 1,
      date: addDays(start, i),
      task: draft.task,
      pages: draft.pages,
      type: draft.type,
      completed: false,
      durationMinutes: Math.max(
        8,
        Math.round(durationBase * (progress < 0.15 ? 0.8 : progress > 0.75 ? 1.15 : 1))
      ),
      difficulty: getDifficulty(progress),
      minimumTask: draft.minimum,
      challengeTask: draft.task,
      energy: progress < 0.18 ? "light" : progress > 0.78 ? "push" : "steady",
    };
    tasks.push(enrichTaskWithDomainContext(goalName, dayTask, i, totalDays, profile, analysis));
  }
  return tasks;
}
