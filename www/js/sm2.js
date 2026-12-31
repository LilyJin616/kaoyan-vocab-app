/**
 * SM-2 动态记忆曲线算法引擎（适配考研英语每日选择题挑战）
 * 支持：
 * - 根据答题正确性、答题耗时与是否求助自动映射回忆质量 q (0~5)
 * - 标准 SuperMemo SM-2 易度因子 (EF) 与动态间隔 (interval) 计算
 * - 每日待复习/新词智能排期 & 未来 7 天遗忘曲线复习预测
 */

(function (root) {
  const MS_PER_DAY = 86400000;

  function formatLocalDate(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }

  function addDays(dateStr, days) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + days);
    return formatLocalDate(dt);
  }

  function diffDays(fromDateStr, toDateStr) {
    const [y1, m1, d1] = fromDateStr.split("-").map(Number);
    const [y2, m2, d2] = toDateStr.split("-").map(Number);
    const t1 = Date.UTC(y1, m1 - 1, d1);
    const t2 = Date.UTC(y2, m2 - 1, d2);
    return Math.round((t2 - t1) / MS_PER_DAY);
  }

  function createInitialRecord(wordId) {
    return {
      id: wordId,
      reps: 0,
      interval: 0,
      ef: 2.5,
      dueDate: null,
      lastDate: null,
      lapses: 0,
      correct: 0,
      total: 0,
      status: "new", // new | learning | review | mastered
    };
  }

  /**
   * 将选择题作答结果映射为 SM-2 质量分 q (0~5)
   * @param {boolean} isCorrect 是否首次选对
   * @param {number} responseMs 反应耗时(毫秒)
   * @param {boolean} usedHint 是否查看了提示/不认识
   * @param {boolean} isRequeueRetry 是否是当日错题回炉重试
   */
  function evaluateQuality({ isCorrect, responseMs = 4000, usedHint = false, isRequeueRetry = false }) {
    if (!isCorrect) return 1; // 答错或点“不认识”
    if (isRequeueRetry) return 3; // 当日错题回炉答对，保守记 3 分
    if (usedHint) return 3;
    if (responseMs <= 3500) return 5; // 秒答掌握
    if (responseMs <= 8000) return 4; // 清晰回忆
    return 3; // 思考较久勉强想起
  }

  /**
   * 标准 SM-2 核心更新函数（纯函数，返回新记录）
   */
  function sm2Review(prevRecord, quality, todayStr = formatLocalDate()) {
    const rec = { ...createInitialRecord(prevRecord?.id), ...(prevRecord || {}) };
    const q = Math.max(0, Math.min(5, Math.round(quality)));

    // 1. 更新易度因子 EF (下限 1.3)
    const delta = 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02);
    const nextEf = Math.max(1.3, Number((rec.ef + delta).toFixed(2)));

    let nextReps = rec.reps;
    let nextInterval = rec.interval;

    // 2. 更新重复次数与下次复习间隔天数
    if (q < 3) {
      // 遗忘：重置连续记忆次数，次日必复习
      nextReps = 0;
      nextInterval = 1;
      rec.lapses += 1;
    } else {
      if (rec.reps === 0) {
        nextInterval = 1;
      } else if (rec.reps === 1) {
        nextInterval = 6;
      } else {
        nextInterval = Math.max(rec.interval + 1, Math.round(rec.interval * nextEf));
      }
      nextReps = rec.reps + 1;
      rec.correct += 1;
    }

    rec.total += 1;
    rec.ef = nextEf;
    rec.reps = nextReps;
    rec.interval = Math.min(nextInterval, 180); // 最长间隔封顶 180 天，确保考研冲刺前必复现
    rec.lastDate = todayStr;
    rec.dueDate = addDays(todayStr, rec.interval);

    // 3. 更新掌握状态
    if (rec.reps >= 4 && rec.interval >= 21) {
      rec.status = "mastered";
    } else if (rec.reps >= 2 && rec.interval >= 6) {
      rec.status = "review";
    } else {
      rec.status = "learning";
    }

    return rec;
  }

  /**
   * 估算单个单词当前的记忆保持率 R (0~100%)
   */
  function estimateRetention(record, todayStr = formatLocalDate()) {
    if (!record || !record.lastDate || record.interval <= 0) return 0;
    const elapsed = Math.max(0, diffDays(record.lastDate, todayStr));
    // 依据艾宾浩斯指数衰减模型 R = exp(-t / S)，令 t = interval 时 R ≈ 85%
    const stability = Math.max(0.8, record.interval / 0.1625);
    const retention = Math.exp(-elapsed / stability);
    return Math.round(Math.max(5, Math.min(100, retention * 100)));
  }

  /**
   * 预测未来 days 天的每日待复习曲线负载
   */
  function forecastSchedule(progressMap, todayStr = formatLocalDate(), days = 7) {
    const result = [];
    for (let i = 0; i < days; i++) {
      const targetDate = addDays(todayStr, i);
      let count = 0;
      for (const id in progressMap) {
        const rec = progressMap[id];
        if (!rec || !rec.dueDate) continue;
        if (i === 0) {
          if (rec.dueDate <= todayStr) count++;
        } else if (rec.dueDate === targetDate) {
          count++;
        }
      }
      result.push({
        date: targetDate,
        label: i === 0 ? "今日" : i === 1 ? "明日" : targetDate.slice(5),
        count,
      });
    }
    return result;
  }

  /**
   * 构建当日打卡队列：到期复习词（按逾期程度+遗忘次数优先）+ 今日新词
   */
  function buildDailyQueue(words, progressMap, settings, todayStr = formatLocalDate()) {
    const dailyNewLimit = Number(settings.dailyNewLimit || 20);
    const dailyReviewLimit = Number(settings.dailyReviewLimit || 80);
    const track = settings.track || "all_smart";

    // 1. 筛选到期复习词
    const dueReviews = [];
    for (const w of words) {
      const rec = progressMap[w.id];
      if (rec && rec.dueDate && rec.dueDate <= todayStr) {
        const overdue = diffDays(rec.dueDate, todayStr);
        dueReviews.push({
          word: w,
          record: rec,
          type: "review",
          priority: overdue * 10 + rec.lapses * 5 + (w.k10 ? 6 : 0),
        });
      }
    }
    dueReviews.sort((a, b) => b.priority - a.priority);
    const selectedReviews = dueReviews.slice(0, dailyReviewLimit);

    // 2. 筛选符合所选词书轨道的未学新词
    const matchesTrack = (w) => {
      if (track === "core_10y") return Boolean(w.k10);
      if (track === "familiar_uncommon") return Boolean(w.fu);
      if (track === "must_know") return w.t === "core_10y" || w.t === "must_know";
      if (track === "basic") return w.t === "basic";
      return true; // all_smart: words 已按 core_10y -> must_know -> basic -> advanced 排序
    };

    // 统计今日已经学过的新词数量，避免同一天重复分配过多新词
    let learnedNewToday = 0;
    for (const id in progressMap) {
      const rec = progressMap[id];
      if (rec && rec.lastDate === todayStr && rec.total === 1 && rec.reps <= 1) {
        learnedNewToday++;
      }
    }
    const remainingNewQuota = Math.max(0, dailyNewLimit - learnedNewToday);

    const newWords = [];
    if (remainingNewQuota > 0) {
      for (const w of words) {
        if (progressMap[w.id]) continue;
        if (!matchesTrack(w)) continue;
        newWords.push({
          word: w,
          record: createInitialRecord(w.id),
          type: "new",
          priority: w.f || 50,
        });
        if (newWords.length >= remainingNewQuota) break;
      }
    }

    // 交错混排复习词与新词（每 2 个复习穿插 1 个新词），提升记忆体验与答题节奏
    const queue = [];
    let rIdx = 0;
    let nIdx = 0;
    while (rIdx < selectedReviews.length || nIdx < newWords.length) {
      if (rIdx < selectedReviews.length) queue.push(selectedReviews[rIdx++]);
      if (rIdx < selectedReviews.length) queue.push(selectedReviews[rIdx++]);
      if (nIdx < newWords.length) queue.push(newWords[nIdx++]);
    }

    return {
      queue,
      reviewCount: selectedReviews.length,
      totalDueCount: dueReviews.length,
      newCount: newWords.length,
      learnedNewToday,
    };
  }

  const api = {
    formatLocalDate,
    addDays,
    diffDays,
    createInitialRecord,
    evaluateQuality,
    sm2Review,
    estimateRetention,
    forecastSchedule,
    buildDailyQueue,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.SM2 = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
