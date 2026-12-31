/**
 * 本地持久化存储引擎（兼容浏览器与 Capacitor WebView 离线运行）
 * 负责：学习进度(SM-2)、每日打卡记录、连续打卡天数、错题收藏与 JSON 备份恢复
 */

(function (root) {
  const STORAGE_KEY = "kaoyan_vocab_sm2_state_v1";

  const DEFAULT_SETTINGS = {
    dailyNewLimit: 20,
    dailyReviewLimit: 80,
    track: "all_smart", // all_smart | core_10y | familiar_uncommon | must_know | basic
    quizMode: "en2cn",  // en2cn | cn2en | mixed
    autoSpeak: true,
    accent: "en-US",    // en-US | en-GB
  };

  function getDefaultState() {
    return {
      version: 1,
      settings: { ...DEFAULT_SETTINGS },
      progress: {},       // { [wordId]: SM2Record }
      checkins: {},       // { "YYYY-MM-DD": { completed: true, studied: 25, correct: 22, totalAnswers: 28, durationSec: 210 } }
      favorites: [],      // [wordId, ...]
      todayLog: {
        date: null,
        answered: 0,
        correct: 0,
        newLearned: 0,
        reviewed: 0,
        wrongIds: [],
      },
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return getDefaultState();
      const parsed = JSON.parse(raw);
      const base = getDefaultState();
      return {
        ...base,
        ...parsed,
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
        progress: parsed.progress || {},
        checkins: parsed.checkins || {},
        favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
        todayLog: { ...base.todayLog, ...(parsed.todayLog || {}) },
      };
    } catch (e) {
      console.warn("Failed to load state, resetting:", e);
      return getDefaultState();
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      console.error("Failed to save state:", e);
      return false;
    }
  }

  function ensureTodayLog(state, todayStr) {
    if (state.todayLog.date !== todayStr) {
      state.todayLog = {
        date: todayStr,
        answered: 0,
        correct: 0,
        newLearned: 0,
        reviewed: 0,
        wrongIds: [],
      };
    }
    return state.todayLog;
  }

  function calculateStreak(checkins, todayStr) {
    const sm2 = root.SM2;
    let streak = 0;
    let cursor = todayStr;
    // 若今日尚未打卡，则从昨日起算连续天数（不立即清零激励）
    if (!checkins[cursor] || !checkins[cursor].completed) {
      cursor = sm2.addDays(todayStr, -1);
    }
    while (checkins[cursor] && checkins[cursor].completed) {
      streak++;
      cursor = sm2.addDays(cursor, -1);
    }
    return streak;
  }

  function exportBackupJson(state) {
    return JSON.stringify(
      {
        app: "KaoyanVocabSM2",
        exportedAt: new Date().toISOString(),
        state,
      },
      null,
      2
    );
  }

  function importBackupJson(jsonText) {
    const parsed = JSON.parse(jsonText);
    const incoming = parsed.state || parsed;
    if (!incoming || typeof incoming.progress !== "object") {
      throw new Error("无效的备份文件格式");
    }
    const base = getDefaultState();
    const merged = {
      ...base,
      ...incoming,
      settings: { ...DEFAULT_SETTINGS, ...(incoming.settings || {}) },
    };
    saveState(merged);
    return merged;
  }

  function resetAll() {
    const fresh = getDefaultState();
    saveState(fresh);
    return fresh;
  }

  root.VocabStore = {
    DEFAULT_SETTINGS,
    loadState,
    saveState,
    ensureTodayLog,
    calculateStreak,
    exportBackupJson,
    importBackupJson,
    resetAll,
  };
})(typeof window !== "undefined" ? window : globalThis);
