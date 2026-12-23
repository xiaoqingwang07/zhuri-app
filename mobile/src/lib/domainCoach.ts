import { DayTask, DEFAULT_GOAL_PROFILE, GoalAnalysis, GoalProfile } from "./types";

type DomainKey =
  | "reading"
  | "fitness"
  | "coding"
  | "language"
  | "exam"
  | "creation"
  | "habit"
  | "life";

interface TaskDraft {
  task: string;
  pages: string;
  type: string;
  /** 忙的时候也做得完的版本 */
  minimum: string;
}

/** 一个阶段里的若干种做法，按天轮换 */
type Phase = [task: string, pages: string, type: string, minimum: string][];

function subjectFromGoal(goal: string): string {
  const book = goal.match(/《([^》]+)》/)?.[1];
  if (book) return book.trim();
  return goal
    .replace(/^\d+\s*天/, "")
    .replace(/读完|看完|学会|完成|养成|坚持|目标|计划/g, "")
    .trim()
    .slice(0, 28) || goal.slice(0, 28);
}

export function inferGoalDomain(goal: string): DomainKey {
  const g = goal.toLowerCase();
  if (/读|书|阅读|看完|《/.test(goal)) return "reading";
  if (/跑|健身|运动|锻炼|马拉松|公里|游泳|骑车|减肥|减重|增肌|瑜伽/.test(goal)) return "fitness";
  if (/开发|编程|代码|app|程序|网站|项目|上线|功能|产品|python|java|爬虫|小程序|react/i.test(g)) return "coding";
  if (/英语|日语|韩语|法语|语言|口语|听力|单词|雅思|托福|发音|对话/.test(goal)) return "language";
  if (/考试|考研|考公|考证|证书|刷题|申论|行测|四六级|备考|面试/.test(goal)) return "exam";
  if (/写作|小说|文章|画|绘|摄影|视频|剪辑|播客|音乐|吉他|钢琴|作品|创作/.test(goal)) return "creation";
  if (/习惯|早起|冥想|打卡|戒|睡眠|整理|日记|自律/.test(goal)) return "habit";
  return "life";
}

function profileTone(profile: GoalProfile) {
  const level =
    profile.currentLevel === "advanced" ? "已有基础" : profile.currentLevel === "some" ? "有一点基础" : "从入门开始";
  const pace =
    profile.pace === "ambitious" ? "可以安排小冲刺" : profile.pace === "gentle" ? "先稳住，不追求猛" : "稳定推进";
  return `${level}，每天约${profile.dailyMinutes}分钟，${pace}`;
}

function knownReadingAnalysis(subject: string): Partial<GoalAnalysis> | null {
  if (/红楼梦/.test(subject)) {
    return {
      expertiseAngle: "不是按页数硬啃，而是抓住贾府结构、宝黛钗关系、金陵十二钗、诗词判词和家族衰败线。",
      successCriteria: ["能说清贾府主要人物关系", "能复述宝黛钗主线变化", "能用3个细节解释盛极而衰"],
      keyMilestones: ["贾府人物地图", "宝黛钗关系线", "大观园与诗社", "抄检大观园", "主题复盘"],
      riskFactors: ["人物太多导致混乱", "只追剧情忽略伏笔", "前80回与后40回阅读预期不同"],
      coachStrategy: "先搭人物地图，再读关键情节，最后用主题线把细节收束。",
    };
  }
  if (/马斯克|elon|musk/i.test(subject)) {
    return {
      expertiseAngle: "按人生阶段和公司战役读：PayPal、SpaceX、Tesla、Twitter/X，以及第一性原理和高压管理的两面性。",
      successCriteria: ["能复述3场关键商业战役", "能解释第一性原理在产品中的用法", "能辨析高压管理的收益和代价"],
      keyMilestones: ["童年与性格底色", "PayPal与创业方法", "SpaceX/Tesla生死战", "Twitter/X争议", "方法论复盘"],
      riskFactors: ["只看传奇不看代价", "公司线索交叉导致断片", "把传记读成鸡血故事"],
      coachStrategy: "用事件-决策-代价-可迁移经验四格法读，不做盲目崇拜。",
    };
  }
  return null;
}

export function buildFallbackGoalAnalysis(
  goal: string,
  profile: GoalProfile = DEFAULT_GOAL_PROFILE
): GoalAnalysis {
  const domain = inferGoalDomain(goal);
  const subject = subjectFromGoal(goal);
  const base = `${subject}；${profileTone(profile)}`;

  if (domain === "reading") {
    const known = knownReadingAnalysis(subject);
    return {
      domain: "阅读理解",
      subject,
      expertiseAngle:
        known?.expertiseAngle || "先识别书的结构、核心问题和作者论证方式，再安排阅读、摘录、复述和输出。",
      successCriteria:
        known?.successCriteria || ["能说清全书主线", "能提炼3-5个关键观点", "能写出自己的判断和行动启发"],
      keyMilestones:
        known?.keyMilestones || ["目录和问题意识", "核心章节精读", "观点卡片", "结构复盘", "输出读后感"],
      riskFactors:
        known?.riskFactors || ["只按页数推进但没有理解", "笔记堆积过多", "后半程疲劳放弃"],
      coachStrategy:
        known?.coachStrategy || `围绕「${base}」做精读陪跑：每天有阅读范围，也必须有一句复述或判断。`,
    };
  }

  const map: Record<DomainKey, GoalAnalysis> = {
    reading: {} as GoalAnalysis,
    fitness: {
      domain: "运动训练",
      subject,
      expertiseAngle: "先做基线评估，再用渐进负荷推进，训练、恢复和测试要一起设计。",
      successCriteria: ["能稳定完成目标动作或距离", "训练后恢复可控", "有可记录的数据进步"],
      keyMilestones: ["基线测试", "动作/配速建立", "容量提升", "专项强化", "终测复盘"],
      riskFactors: ["一开始过猛导致受伤", "只训练不恢复", "没有记录无法调整"],
      coachStrategy: `按「${base}」安排强弱交替，宁可稳一点，也不能把身体练崩。`,
    },
    coding: {
      domain: "项目/编程",
      subject,
      expertiseAngle: "像做真实项目一样拆：需求边界、技术方案、最小可用版本、实现、测试、发布反馈。",
      successCriteria: ["能跑通核心功能", "有可演示成果", "知道下一版要优化什么"],
      keyMilestones: ["需求拆解", "技术骨架", "核心功能", "测试修复", "发布复盘"],
      riskFactors: ["一上来做太大", "卡在环境配置", "只写功能不验证"],
      coachStrategy: `把「${base}」压成一个可以交付的 MVP，每天都产出可见增量。`,
    },
    language: {
      domain: "语言训练",
      subject,
      expertiseAngle: "输入和输出必须配对：词汇、听力、跟读、口语/写作输出、错题复盘一起走。",
      successCriteria: ["能完成目标场景表达", "听说读写至少一项有明显进步", "有可复用表达库"],
      keyMilestones: ["基线录音/测试", "高频输入", "跟读模仿", "场景输出", "复测"],
      riskFactors: ["只背不说", "材料太难", "缺少复听和纠音"],
      coachStrategy: `围绕「${base}」每天制造一次真实输出，避免只收集资料。`,
    },
    exam: {
      domain: "备考训练",
      subject,
      expertiseAngle: "先拆考纲和题型，再用薄弱点驱动刷题，错题本和模拟测试决定后续安排。",
      successCriteria: ["明确高频考点", "错题能复盘归因", "模拟表现趋于稳定"],
      keyMilestones: ["考纲扫描", "题型基线", "模块训练", "限时模拟", "错题回炉"],
      riskFactors: ["盲目刷题", "不复盘错因", "临近考试才做限时训练"],
      coachStrategy: `按「${base}」少做无效努力，每天都要留下一个可修正的错因。`,
    },
    creation: {
      domain: "创作训练",
      subject,
      expertiseAngle: "创作目标要同时拆灵感输入、技法练习、作品产出和反馈迭代。",
      successCriteria: ["有可展示作品", "能说清创作意图", "至少完成一次修改迭代"],
      keyMilestones: ["参考收集", "技法练习", "草稿/样片", "反馈修改", "发布归档"],
      riskFactors: ["只找灵感不动手", "过早追求完美", "没有反馈闭环"],
      coachStrategy: `围绕「${base}」保证每天有小产出，先完成再打磨。`,
    },
    habit: {
      domain: "习惯养成",
      subject,
      expertiseAngle: "习惯不是靠意志硬扛，要设计触发点、最低动作、环境阻力和复盘机制。",
      successCriteria: ["能在固定触发点行动", "中断后能恢复", "完成记录可持续"],
      keyMilestones: ["触发点设计", "最低动作", "环境改造", "连续执行", "复盘固化"],
      riskFactors: ["目标动作太大", "没有固定场景", "漏一天后直接放弃"],
      coachStrategy: `把「${base}」改造成低摩擦动作，让用户先赢下开始。`,
    },
    life: {
      domain: "综合目标",
      subject,
      expertiseAngle: "先定义可验收结果，再拆成调研、执行、反馈和复盘四个阶段。",
      successCriteria: ["每天有可见进展", "阶段结果能被验收", "能根据反馈调整"],
      keyMilestones: ["目标澄清", "资源准备", "关键执行", "验收调整", "总结迁移"],
      riskFactors: ["目标太虚", "动作不可衡量", "缺少反馈"],
      coachStrategy: `先把「${base}」落成可检查动作，再按天推进。`,
    },
  };

  return map[domain];
}

function pick<T>(items: T[], index: number, total: number): T {
  const ratio = total <= 1 ? 0 : index / (total - 1);
  return items[Math.min(items.length - 1, Math.floor(ratio * items.length))];
}

const FITNESS_PHASES: Phase[] = [
  [
    ["做一次基线测试并记录", "基线", "warmup", "热身后只测一项"],
    ["练热身流程和呼吸节奏", "热身", "warmup", "做 5 分钟热身"],
    ["拆练两个基础动作", "动作", "practice", "只练一个动作 5 分钟"],
  ],
  [
    ["按基线强度完成一次训练", "基础量", "workout", "做一半的量"],
    ["练动作质量，放慢节奏", "技术", "practice", "慢做一组"],
    ["轻松强度持续活动", "耐力", "workout", "快走 10 分钟"],
    ["拉伸放松，记录身体反应", "恢复", "recovery", "拉伸 5 分钟"],
  ],
  [
    ["训练量比上次略加一点", "加量", "workout", "按上次的量做一半"],
    ["做一组稍快的间歇", "间歇", "workout", "做两个间歇"],
    ["补弱项和核心力量", "力量", "practice", "做一组核心"],
    ["低强度恢复，不追数据", "恢复", "recovery", "散步 10 分钟"],
  ],
  [
    ["按目标强度做专项训练", "专项", "workout", "完成专项的前半段"],
    ["模拟终测的一段", "模拟", "mock", "只模拟开头部分"],
    ["减量调整，睡够", "减量", "recovery", "拉伸 5 分钟"],
  ],
  [
    ["复测并和基线对比", "复测", "mock", "复测一项"],
    ["终测并写下下一步", "终测", "summary", "记下本次结果"],
  ],
];

const CODING_PHASES: Phase[] = [
  [
    ["写清做完长什么样", "需求清单", "planning", "写 3 条验收标准"],
    ["画出核心流程和页面", "流程图", "planning", "画主流程草图"],
    ["定技术方案，列风险", "方案", "planning", "列 2 个最大风险"],
  ],
  [
    ["搭好能跑起来的骨架", "项目骨架", "coding", "跑通 Hello World"],
    ["打通一条最小链路", "端到端", "coding", "接通一个接口或页面"],
    ["接上数据存取", "数据层", "coding", "存读一条数据"],
  ],
  [
    ["实现一个核心功能点", "功能", "coding", "写出函数和占位"],
    ["补上输入校验和报错", "健壮性", "coding", "处理一种异常"],
    ["整理代码，提交一版", "重构", "coding", "提交当前进度"],
    ["自己当用户走一遍", "试用", "review", "记下 3 个别扭处"],
  ],
  [
    ["列 Bug 清单并修最严重的", "Bug清单", "debugging", "修一个小问题"],
    ["给关键路径补测试", "测试", "debugging", "写一个测试"],
    ["请别人试用并记录反馈", "反馈", "review", "发给一个人试"],
  ],
  [
    ["写使用说明和演示脚本", "说明", "design", "写 5 行说明"],
    ["发布并列出下一版计划", "发布复盘", "summary", "录一段演示"],
  ],
];

const LANGUAGE_PHASES: Phase[] = [
  [
    ["录一段基线表达", "录音", "speaking", "说 3 句并录下"],
    ["收集常用场景表达", "表达库", "learn", "记 5 个表达"],
    ["精听一段并标出生词", "听力", "listening", "听 3 分钟"],
  ],
  [
    ["跟读一段并对比原声", "跟读", "listening", "跟读 5 句"],
    ["复述刚听过的材料", "复述", "speaking", "复述 3 句"],
    ["用新表达造句", "造句", "practice", "造 3 个句子"],
    ["隔天复现前几天的表达", "复习", "review", "回忆 5 个表达"],
  ],
  [
    ["模拟一个场景对话", "场景", "speaking", "练一问一答"],
    ["写一小段并改错", "写作", "practice", "写 3 句话"],
    ["复盘高频错误", "错句清单", "review", "改 2 个错句"],
  ],
  [
    ["限时开口讲一个话题", "话题", "speaking", "讲 30 秒"],
    ["换更难的材料听说一遍", "进阶", "listening", "听并跟读 2 分钟"],
  ],
  [
    ["整理最有用的表达清单", "清单", "review", "挑 10 个表达"],
    ["复测录音并对比基线", "对比复测", "summary", "重录开头 3 句"],
  ],
];

const EXAM_PHASES: Phase[] = [
  [
    ["拆考纲和题型分值", "考点地图", "planning", "看一遍考纲目录"],
    ["做一套基线题找弱项", "基线", "exam", "做 5 道题"],
    ["按分值排出复习顺序", "优先级", "planning", "圈出 3 个高频点"],
  ],
  [
    ["过一个模块的知识点", "知识点", "learn", "看一个小节"],
    ["做该模块基础题", "基础题", "exam", "做 5 道题"],
    ["整理错题和错因", "错题本", "review", "归因 2 道错题"],
    ["默写本周要点", "回忆", "review", "默写 5 个要点"],
  ],
  [
    ["专攻一个薄弱题型", "薄弱题型", "practice", "做 3 道同类题"],
    ["重做之前的错题", "错题回炉", "review", "重做 3 道"],
    ["限时完成一组题", "限时练", "mock", "限时做 5 道"],
  ],
  [
    ["整套限时模拟", "模拟卷", "mock", "限时做一个部分"],
    ["分析模拟卷失分点", "失分分析", "review", "看 3 道错题"],
  ],
  [
    ["过一遍错题和易混点", "查漏", "review", "翻一遍错题本"],
    ["调整作息，列考场清单", "收尾", "summary", "列考场清单"],
  ],
];

const CREATION_PHASES: Phase[] = [
  [
    ["定主题和成品形态", "主题", "planning", "写一句话主题"],
    ["收集参考并记下亮点", "参考", "learn", "看 3 个参考"],
  ],
  [
    ["练一个基础技法", "技法", "practice", "练 5 分钟"],
    ["做一个粗糙小样", "小样", "creation", "起个开头"],
    ["临摹一段喜欢的作品", "临摹", "practice", "临摹一小处"],
  ],
  [
    ["产出一部分初稿", "初稿", "creation", "做出一小段"],
    ["回看初稿，改一处硬伤", "修改", "review", "改一个细节"],
    ["补齐缺的部分", "补全", "creation", "列出缺什么"],
  ],
  [
    ["请人看并记录反馈", "反馈", "review", "发给一个人看"],
    ["按反馈修改一轮", "迭代", "creation", "改一条反馈"],
    ["打磨开头和结尾", "打磨", "creation", "只改开头"],
  ],
  [
    ["整理归档并写创作笔记", "归档", "notes", "写 3 句笔记"],
    ["发布或展示成品", "发布", "summary", "给一个人展示"],
  ],
];

const HABIT_PHASES: Phase[] = [
  [
    ["定好触发时间和地点", "触发点", "planning", "写下触发句"],
    ["把起步动作缩到 2 分钟", "起步", "habit", "只做 2 分钟"],
    ["布置环境，减少阻力", "环境", "planning", "挪走一个干扰物"],
  ],
  [
    ["按触发点做一次并打勾", "执行", "habit", "只做 2 分钟"],
    ["做完记一句当时的感受", "记录", "habit", "打个勾"],
    ["提前备好明天要用的东西", "准备", "planning", "摆好一样东西"],
  ],
  [
    ["比起步时多做一点", "加量", "habit", "保持 2 分钟"],
    ["找出最容易漏掉的场景", "复盘", "review", "写下一个场景"],
    ["给忙碌日定补救规则", "补救", "planning", "写一句补救规则"],
  ],
  [
    ["换个状态差的时段也做到", "抗干扰", "habit", "做最小版本"],
    ["回看记录，改进触发点", "回顾", "review", "翻一遍记录"],
  ],
  [
    ["写下已经稳定的做法", "固化", "notes", "写 3 句"],
    ["定下一阶段的小目标", "收尾", "summary", "写一个下一步"],
  ],
];

function generalPhases(subject: string): Phase[] {
  const name = `「${subject.slice(0, 10)}」`;
  return [
    [
      [`写清${name}做到什么算完成`, "验收标准", "planning", "写 1 条标准"],
      [`盘点现状和手头资源`, "现状", "planning", "列 3 项现状"],
      [`把${name}拆成几个小步`, "拆解", "planning", "列出第一步"],
    ],
    [
      [`查一份${name}的做法`, "资料", "learn", "收藏一份资料"],
      [`动手做${name}最小的一步`, "起步", "practice", "做 10 分钟"],
      [`记录卡住的地方`, "卡点", "review", "写一个卡点"],
    ],
    [
      [`推进${name}最关键的一块`, "关键步", "practice", "做关键步的开头"],
      [`解决一个最碍事的卡点`, "攻坚", "practice", "想 2 个办法"],
      [`拿出一个看得见的半成品`, "半成品", "practice", "留下一点产出"],
      [`对照标准检查差距`, "检查", "review", "找出 1 个差距"],
    ],
    [
      [`请别人看看成果，听意见`, "反馈", "review", "问一个人"],
      [`按意见补齐短板`, "补短板", "practice", "改一处"],
    ],
    [
      [`整理成果和经验`, "整理", "notes", "写 3 句经验"],
      [`验收${name}并定下一步`, "收尾", "summary", "对照标准打分"],
    ],
  ];
}

function readingPhases(
  goal: string,
  subject: string,
  totalDays: number
): { phases: Phase[]; onePerDay?: boolean } {
  const known: [RegExp, [string, string][]][] = [
    [/红楼梦/, [["贾府人物地图", "人物关系"], ["宝黛钗初见线", "宝黛钗"], ["刘姥姥视角", "阶层对照"], ["大观园与诗社", "大观园"], ["抄检大观园", "转折事件"], ["十二钗命运线", "人物命运"], ["盛衰主题", "全书主题"]]],
    [/马斯克|elon|musk/i, [["童年与性格底色", "早期经历"], ["PayPal创业战", "PayPal"], ["SpaceX生死局", "SpaceX"], ["Tesla关键决策", "Tesla"], ["Twitter/X争议", "Twitter/X"], ["第一性原理", "方法论"], ["可迁移经验", "总结"]]],
  ];
  const themes = known.find(([pattern]) => pattern.test(subject))?.[1];
  if (themes) {
    return {
      phases: themes.map(([theme, pages]): Phase => [
        [`精读${theme}`, pages, "reading", "读 5 页"],
        [`用自己的话复述${theme}`, pages, "notes", "复述 3 句"],
        [`摘录${theme}的关键细节`, pages, "notes", "摘 1 处细节"],
        [`回看${theme}并写判断`, pages, "review", "写 1 句判断"],
      ]),
    };
  }

  const book = goal.match(/《([^》]+)》/)?.[1]?.trim() || subject;
  // 不知道书的实际页数，按 300 页估算；每天至少一页，多出来的日子归到回顾阶段
  const readingDays = Math.min(300, Math.max(1, Math.floor(totalDays * 0.9)));
  const chunk = (i: number): Phase[number] => {
    const from = Math.floor((i * 300) / readingDays) + 1;
    const to = Math.floor(((i + 1) * 300) / readingDays);
    return [`阅读《${book}》第${from}-${to}页`, `P${from}-P${to}`, "reading", `读到第${Math.floor((from + to) / 2)}页`];
  };
  return {
    onePerDay: true,
    phases: [
      ...Array.from({ length: readingDays }, (_, i): Phase => [chunk(i)]),
      [
        ["回顾全书结构，画一张提纲", "全书", "notes", "列 3 个要点"],
        ["挑最有用的观点配上例子", "观点", "notes", "写 1 个观点"],
        ["写读后感和下一步行动", "总结", "summary", "写 3 句感想"],
      ],
    ],
  };
}

/** onePerDay：阅读按页推进时，每个读书日本身就是一个阶段，不再按比例分配 */
function phasesFor(goal: string, totalDays: number): { phases: Phase[]; onePerDay?: boolean } {
  const subject = subjectFromGoal(goal);
  switch (inferGoalDomain(goal)) {
    case "reading":
      return readingPhases(goal, subject, totalDays);
    case "fitness":
      return { phases: FITNESS_PHASES };
    case "coding":
      return { phases: CODING_PHASES };
    case "language":
      return { phases: LANGUAGE_PHASES };
    case "exam":
      return { phases: EXAM_PHASES };
    case "creation":
      return { phases: CREATION_PHASES };
    case "habit":
      return { phases: HABIT_PHASES };
    default:
      return { phases: generalPhases(subject) };
  }
}

/** 阶段按天数平均分配，阶段内轮换做法；做法用完一轮后标出轮次，避免两天看起来一样 */
export function buildDomainTaskDraft(goal: string, index: number, totalDays: number): TaskDraft {
  const { phases, onePerDay } = phasesFor(goal, totalDays);
  const phaseIndexOf = (day: number) =>
    Math.min(phases.length - 1, onePerDay ? day : Math.floor((day * phases.length) / totalDays));

  const phaseIndex = phaseIndexOf(index);
  const phase = phases[phaseIndex];
  let offset = 0;
  while (offset < index && phaseIndexOf(index - offset - 1) === phaseIndex) offset++;

  const isLastDay = index === totalDays - 1;
  const [task, pages, type, minimum] = isLastDay
    ? phases[phases.length - 1][phases[phases.length - 1].length - 1]
    : phase[offset % phase.length];
  const round = isLastDay ? 0 : Math.floor(offset / phase.length);
  const label = round > 0 ? `${task} · 第${round + 1}轮` : task;
  // 「收官」把最后一天和前面轮到过的同一条区分开
  return { task: isLastDay ? `收官：${label}` : label, pages, type, minimum };
}

export function enrichTaskWithDomainContext(
  goal: string,
  task: DayTask,
  index: number,
  totalDays: number,
  profile: GoalProfile = DEFAULT_GOAL_PROFILE,
  analysis = buildFallbackGoalAnalysis(goal, profile)
): DayTask {
  const milestone = pick(analysis.keyMilestones, index, totalDays);
  const risk = pick(analysis.riskFactors, index, totalDays);
  return {
    ...task,
    focus: task.focus || milestone,
    rationale: task.rationale || `今天先处理「${milestone}」，比泛泛推进更容易形成真实进展。`,
    successCheck: task.successCheck || `能说清或展示「${milestone}」的一个具体结果。`,
    coachTip: task.coachTip || `别追求一次做完，避开「${risk}」，先把今天这一步做扎实。`,
  };
}
