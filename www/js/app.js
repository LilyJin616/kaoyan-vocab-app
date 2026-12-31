/**
 * 研词打卡 - 主应用控制器
 * 连接词库数据、SM-2 动态记忆曲线引擎、每日选择题挑战、词库检索与打卡日历
 */
(function () {
  const $ = (id) => document.getElementById(id);

  const TRACK_NAMES = {
    all_smart: "智能全库",
    core_10y: "近10年高频",
    familiar_uncommon: "熟词僻义专项",
    must_know: "红宝书必考词",
    basic: "大纲基础词",
  };

  let allWords = [];
  let wordById = {};
  let quizIndex = null;
  let state = null;
  let todayStr = SM2.formatLocalDate();

  // 当前选择题挑战会话状态
  let session = null;

  // 词库检索分页状态
  let dictFilter = "all";
  let dictQuery = "";
  let dictFiltered = [];
  let dictRenderedCount = 0;
  const DICT_PAGE_SIZE = 40;

  // 打卡日历当前月份
  let calYear = new Date().getFullYear();
  let calMonth = new Date().getMonth(); // 0-11

  // 当前详情弹窗单词
  let detailWordObj = null;

  // ==================== 工具函数 ====================
  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 2300);
  }

  function speakWord(text) {
    if (!text) return;
    try {
      if (typeof window.speechSynthesis === "undefined") return;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = state?.settings?.accent || "en-US";
      utter.rate = 0.92;
      window.speechSynthesis.speak(utter);
    } catch (e) {
      // 静默容错（部分离线 WebView 无系统语音包）
    }
  }

  function isFavorite(wordId) {
    return state.favorites.includes(wordId);
  }

  function toggleFavorite(wordId) {
    const idx = state.favorites.indexOf(wordId);
    if (idx >= 0) {
      state.favorites.splice(idx, 1);
      showToast("已取消收藏");
    } else {
      state.favorites.push(wordId);
      showToast("已加入收藏夹 ⭐");
    }
    VocabStore.saveState(state);
    return idx < 0;
  }

  // ==================== 初始化 ====================
  async function init() {
    todayStr = SM2.formatLocalDate();
    state = VocabStore.loadState();
    VocabStore.ensureTodayLog(state, todayStr);

    // 恢复深色模式偏好
    const savedTheme = localStorage.getItem("kaoyan_theme");
    if (savedTheme === "dark") {
      document.body.classList.add("dark");
      $("themeToggleBtn").textContent = "☀️";
    }

    try {
      const resp = await fetch("./data/kaoyan_words.json");
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      allWords = await resp.json();
      wordById = {};
      for (const w of allWords) wordById[w.id] = w;
      quizIndex = QuizEngine.createWordIndex(allWords);
    } catch (err) {
      $("loadingView").innerHTML = `
        <div style="text-align:center;padding:24px;">
          <p style="font-size:16px;font-weight:700;color:var(--red);">词库加载失败</p>
          <p style="font-size:13px;color:var(--text-2);">${escapeHtml(err.message)}</p>
          <p style="font-size:12px;color:var(--text-3);">请通过本地 HTTP 服务或打包后的手机 App 打开。</p>
        </div>
      `;
      return;
    }

    bindEvents();
    syncSettingsUI();
    renderAll();
    $("loadingView").classList.add("hidden");

    // 注册离线 Service Worker（PWA 模式可用，Capacitor 本地协议下安全忽略）
    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }
  }

  function renderAll() {
    todayStr = SM2.formatLocalDate();
    VocabStore.ensureTodayLog(state, todayStr);
    renderTopBar();
    renderHome();
    renderDict();
    renderStats();
  }

  function renderTopBar() {
    const streak = VocabStore.calculateStreak(state.checkins, todayStr);
    $("streakCount").textContent = streak;
  }

  // ==================== Tab 1: 今日打卡主页 ====================
  function renderHome() {
    const plan = SM2.buildDailyQueue(allWords, state.progress, state.settings, todayStr);
    const checkin = state.checkins[todayStr];
    const isCheckedIn = Boolean(checkin && checkin.completed);
    const log = state.todayLog;

    const now = new Date();
    const weekNames = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
    $("homeDateLabel").textContent = `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日 · ${weekNames[now.getDay()]}`;

    $("homeDueCount").textContent = plan.reviewCount;
    $("homeNewCount").textContent = plan.newCount;
    $("homeDoneToday").textContent = log.answered;

    const remainingTotal = plan.queue.length;
    const completedUnits = log.newLearned + log.reviewed;
    const totalUnits = Math.max(1, completedUnits + remainingTotal);
    const pct = remainingTotal === 0 && (isCheckedIn || completedUnits > 0)
      ? 100
      : Math.min(99, Math.round((completedUnits / totalUnits) * 100));

    $("homeProgressBar").style.width = `${pct}%`;
    $("homeProgressText").textContent = `今日任务进度 ${pct}%`;
    $("homeAccuracyText").textContent =
      log.answered > 0 ? `今日正确率 ${Math.round((log.correct / log.answered) * 100)}%` : "正确率 --";

    const badge = $("homeCheckinBadge");
    const startBtn = $("startChallengeBtn");
    const bonusBtn = $("bonusSprintBtn");

    if (isCheckedIn && remainingTotal === 0) {
      badge.textContent = "✓ 今日已打卡";
      badge.classList.add("done");
      $("homeHeadline").textContent = "太棒了！今日记忆任务已清空";
      startBtn.innerHTML = `<span>再练 10 词巩固冲刺</span><span class="btn-arrow">⚡</span>`;
      startBtn.dataset.mode = "bonus";
      bonusBtn.classList.add("hidden");
    } else if (remainingTotal === 0) {
      badge.textContent = "待完成";
      badge.classList.remove("done");
      $("homeHeadline").textContent = "当前轨道词库已全部学完！";
      startBtn.innerHTML = `<span>随机抽测 10 词复习</span><span class="btn-arrow">→</span>`;
      startBtn.dataset.mode = "bonus";
      bonusBtn.classList.add("hidden");
    } else {
      badge.textContent = isCheckedIn ? "✓ 已打卡" : "未打卡";
      badge.classList.toggle("done", isCheckedIn);
      $("homeHeadline").textContent =
        completedUnits > 0
          ? `还剩 ${remainingTotal} 词即可完成打卡`
          : `今日需攻克 ${remainingTotal} 个考研词`;
      startBtn.innerHTML = `<span>${completedUnits > 0 ? "继续今日选择题挑战" : "开始今日选择题挑战"}</span><span class="btn-arrow">→</span>`;
      startBtn.dataset.mode = "daily";
      bonusBtn.classList.toggle("hidden", !isCheckedIn);
    }

    // 高亮当前词书轨道
    $("currentTrackHint").textContent = TRACK_NAMES[state.settings.track] || "智能全库";
    document.querySelectorAll(".track-chip").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.track === state.settings.track);
    });

    // 渲染未来 7 天 SM-2 记忆曲线预测柱状图
    const forecast = SM2.forecastSchedule(state.progress, todayStr, 7);
    const maxCount = Math.max(10, ...forecast.map((d) => d.count));
    $("forecastChart").innerHTML = forecast
      .map((item, idx) => {
        const hPct = item.count === 0 ? 4 : Math.max(10, Math.round((item.count / maxCount) * 100));
        return `
          <div class="fc-col ${idx === 0 ? "is-today" : ""}">
            <span class="fc-num">${item.count}</span>
            <div class="fc-bar-wrap">
              <div class="fc-bar" style="height:${hPct}%"></div>
            </div>
            <span class="fc-lbl">${item.label}</span>
          </div>
        `;
      })
      .join("");

    // 统计总体进度
    let core10Total = 0, core10Done = 0;
    let fuTotal = 0, fuDone = 0;
    let allStudied = 0, allMastered = 0;

    for (const w of allWords) {
      const rec = state.progress[w.id];
      const studied = Boolean(rec && rec.total > 0);
      if (studied) allStudied++;
      if (rec && rec.status === "mastered") allMastered++;
      if (w.k10) {
        core10Total++;
        if (studied) core10Done++;
      }
      if (w.fu) {
        fuTotal++;
        if (studied) fuDone++;
      }
    }

    $("overallMasteredRatio").textContent = `已掌握 ${allMastered} / ${allWords.length}`;
    $("ovCore10yText").textContent = `${core10Done} / ${core10Total}`;
    $("ovCore10yBar").style.width = `${core10Total ? Math.round((core10Done / core10Total) * 100) : 0}%`;
    $("ovFuText").textContent = `${fuDone} / ${fuTotal}`;
    $("ovFuBar").style.width = `${fuTotal ? Math.round((fuDone / fuTotal) * 100) : 0}%`;
    $("ovAllText").textContent = `${allStudied} / ${allWords.length}`;
    $("ovAllBar").style.width = `${allWords.length ? Math.round((allStudied / allWords.length) * 100) : 0}%`;
  }

  // ==================== 核心：每日选择题挑战引擎 ====================
  function startChallenge(mode = "daily", customWords = null) {
    let queue = [];
    if (mode === "custom" && Array.isArray(customWords)) {
      queue = customWords.slice(0, 30).map((w) => ({
        word: w,
        record: state.progress[w.id] || SM2.createInitialRecord(w.id),
        type: state.progress[w.id] ? "review" : "new",
        isRequeueRetry: false,
      }));
    } else if (mode === "bonus") {
      // 加练 10 词：优先未学的新词，若全学完则挑留存率最低的已学词
      const track = state.settings.track || "all_smart";
      const matchTrack = (w) => {
        if (track === "core_10y") return Boolean(w.k10);
        if (track === "familiar_uncommon") return Boolean(w.fu);
        if (track === "must_know") return w.t === "core_10y" || w.t === "must_know";
        return true;
      };
      const unlearned = allWords.filter((w) => !state.progress[w.id] && matchTrack(w)).slice(0, 10);
      if (unlearned.length > 0) {
        queue = unlearned.map((w) => ({
          word: w,
          record: SM2.createInitialRecord(w.id),
          type: "new",
          isRequeueRetry: false,
        }));
      } else {
        const studied = allWords
          .filter((w) => state.progress[w.id])
          .sort((a, b) => SM2.estimateRetention(state.progress[a.id], todayStr) - SM2.estimateRetention(state.progress[b.id], todayStr))
          .slice(0, 10);
        queue = studied.map((w) => ({
          word: w,
          record: state.progress[w.id],
          type: "review",
          isRequeueRetry: false,
        }));
      }
    } else {
      const plan = SM2.buildDailyQueue(allWords, state.progress, state.settings, todayStr);
      queue = plan.queue.map((it) => ({ ...it, isRequeueRetry: false }));
    }

    if (queue.length === 0) {
      showToast("当前没有可挑战的单词，请切换词书轨道");
      return;
    }

    session = {
      mode,
      queue,
      initialCount: queue.length,
      completedCount: 0,
      firstTryTotal: 0,
      firstTryCorrect: 0,
      missedWordIds: new Set(),
      currentItem: null,
      currentQuestion: null,
      questionStartTime: 0,
      usedHint: false,
      answered: false,
      startedAt: Date.now(),
    };

    $("quizOverlay").classList.remove("hidden");
    document.body.style.overflow = "hidden";
    loadNextQuestion();
  }

  function closeQuiz() {
    $("quizOverlay").classList.add("hidden");
    document.body.style.overflow = "";
    session = null;
    renderAll();
  }

  function loadNextQuestion() {
    if (!session || session.queue.length === 0) {
      finishSession();
      return;
    }

    const item = session.queue.shift();
    const latestRec = state.progress[item.word.id] || item.record;
    item.record = latestRec;

    session.currentItem = item;
    session.currentQuestion = QuizEngine.generateQuestion(
      item.word,
      quizIndex,
      state.settings.quizMode,
      latestRec
    );
    session.questionStartTime = Date.now();
    session.usedHint = false;
    session.answered = false;

    renderCurrentQuestion();
  }

  function renderCurrentQuestion() {
    const item = session.currentItem;
    const q = session.currentQuestion;
    const w = item.word;
    const rec = item.record;

    // 进度条
    const remaining = session.queue.length + 1;
    const denom = Math.max(session.initialCount, session.completedCount + remaining);
    const pct = Math.min(100, Math.round((session.completedCount / denom) * 100));
    $("quizCounter").textContent = `已完成 ${session.completedCount} · 剩余 ${remaining}`;
    $("quizProgressFill").style.width = `${Math.max(4, pct)}%`;

    const typeBadge = $("quizTypeBadge");
    if (item.isRequeueRetry) {
      typeBadge.textContent = "🔁 错题回炉";
      typeBadge.className = "quiz-type-badge retry";
    } else if (item.type === "review") {
      typeBadge.textContent = "曲线复习";
      typeBadge.className = "quiz-type-badge review";
    } else {
      typeBadge.textContent = "今日新词";
      typeBadge.className = "quiz-type-badge";
    }

    // 收藏按钮
    $("quizFavBtn").textContent = isFavorite(w.id) ? "★" : "☆";
    $("quizFavBtn").style.color = isFavorite(w.id) ? "var(--gold)" : "";

    // 顶部重点标签（答题前仅提示高频身份，不泄露释义）
    const badges = [];
    if (w.k10) badges.push(`<span class="mini-tag tag-10y">🔥 近10年考研高频</span>`);
    if (w.fu) badges.push(`<span class="mini-tag tag-fu">⚡ 熟词僻义注意</span>`);
    if (!w.k10 && w.t === "must_know") badges.push(`<span class="mini-tag tag-learning">红宝书必考词</span>`);
    $("quizBadgesRow").innerHTML = badges.join("");

    // 题干
    const promptEl = $("quizPrompt");
    promptEl.textContent = q.prompt;
    promptEl.classList.toggle("cn-prompt", q.mode === "cn2en");

    $("quizPosTag").textContent = w.pos && w.pos !== "other" ? `${w.pos}.` : "考研词";
    $("quizSpeakBtn").classList.toggle("hidden", q.mode === "cn2en");

    if (rec && rec.total > 0) {
      const ret = SM2.estimateRetention(rec, todayStr);
      $("quizSm2Mini").textContent = `已复习${rec.reps}次 · EF ${rec.ef.toFixed(2)} · 留存${ret}%`;
    } else {
      $("quizSm2Mini").textContent = "首次学习 · SM-2 待建模";
    }

    // 渲染四个选项
    $("quizOptions").innerHTML = q.options
      .map(
        (opt, idx) => `
        <button class="option-btn" data-idx="${idx}" data-correct="${opt.isCorrect ? "1" : "0"}">
          <span class="opt-key">${opt.key}</span>
          <span class="opt-text">${escapeHtml(opt.label)}</span>
        </button>
      `
      )
      .join("");

    // 重置提示与解析区
    $("quizHelperRow").classList.remove("hidden");
    $("quizHintBanner").classList.add("hidden");
    $("quizHintBtn").classList.toggle("hidden", !(w.ph && w.ph.length > 0));
    $("quizFeedbackCard").classList.add("hidden");

    // 滚动到顶部并自动朗读
    $("quizBody").scrollTop = 0;
    if (state.settings.autoSpeak && q.mode === "en2cn") {
      speakWord(w.w);
    }
  }

  function handleOptionSelect(chosenIdx, isDontKnow = false) {
    if (!session || session.answered) return;
    session.answered = true;

    const item = session.currentItem;
    const q = session.currentQuestion;
    const w = item.word;
    const elapsedMs = Date.now() - session.questionStartTime;

    const chosenOpt = !isDontKnow && chosenIdx >= 0 ? q.options[chosenIdx] : null;
    const isCorrect = Boolean(chosenOpt && chosenOpt.isCorrect);

    // 禁用并着色所有选项
    const buttons = $("quizOptions").querySelectorAll(".option-btn");
    buttons.forEach((btn, idx) => {
      btn.disabled = true;
      const opt = q.options[idx];
      if (opt.isCorrect) {
        btn.classList.add("correct");
      } else if (idx === chosenIdx) {
        btn.classList.add("wrong");
      } else {
        btn.classList.add("dimmed");
      }
    });

    $("quizHelperRow").classList.add("hidden");

    // 汉选英答完后自动朗读正确答案发音
    if (state.settings.autoSpeak && q.mode === "cn2en") {
      speakWord(w.w);
    }

    // 计算 SM-2 质量分并更新记忆曲线
    const quality = SM2.evaluateQuality({
      isCorrect,
      responseMs: elapsedMs,
      usedHint: session.usedHint,
      isRequeueRetry: item.isRequeueRetry,
    });

    const prevRec = state.progress[w.id] || SM2.createInitialRecord(w.id);
    const isFirstTimeInSession = !item.isRequeueRetry;

    if (isFirstTimeInSession) {
      session.firstTryTotal++;
      if (isCorrect) session.firstTryCorrect++;
    }

    let updatedRec;
    if (isCorrect) {
      // 若本轮曾错题回炉，答对时保留 interval=1（明日必须再巩固），仅完成本轮通关
      if (item.isRequeueRetry) {
        updatedRec = { ...prevRec };
        updatedRec.correct += 1;
        updatedRec.total += 1;
      } else {
        updatedRec = SM2.sm2Review(prevRec, quality, todayStr);
      }
      session.completedCount++;

      // 更新今日统计
      state.todayLog.answered++;
      state.todayLog.correct++;
      if (isFirstTimeInSession) {
        if (item.type === "new") state.todayLog.newLearned++;
        else state.todayLog.reviewed++;
      }
    } else {
      // 答错或点不认识：仅首次答错触发 SM-2 重置，并加入本轮回炉队列
      if (!session.missedWordIds.has(w.id)) {
        updatedRec = SM2.sm2Review(prevRec, 1, todayStr);
        session.missedWordIds.add(w.id);
      } else {
        updatedRec = { ...prevRec, lapses: prevRec.lapses + 1, total: prevRec.total + 1 };
      }

      state.todayLog.answered++;
      if (!state.todayLog.wrongIds.includes(w.id)) {
        state.todayLog.wrongIds.push(w.id);
      }

      // 插入到剩余队列后方第 3~4 位，强制回炉重测
      const insertAt = Math.min(session.queue.length, 3);
      session.queue.splice(insertAt, 0, {
        ...item,
        record: updatedRec,
        isRequeueRetry: true,
      });
    }

    state.progress[w.id] = updatedRec;
    VocabStore.saveState(state);

    renderFeedbackCard(w, updatedRec, isCorrect, quality, item.isRequeueRetry);
  }

  function renderFeedbackCard(w, rec, isCorrect, quality, isRetry) {
    const fbCard = $("quizFeedbackCard");
    const fbHeader = $("fbHeader");

    if (isCorrect) {
      fbHeader.className = "fb-header ok";
      if (isRetry) {
        $("fbStatusText").textContent = "✅ 回炉巩固通过";
        $("fbNextReview").textContent = `明日复习 (${rec.dueDate.slice(5)} · EF ${rec.ef.toFixed(2)})`;
      } else if (quality === 5) {
        $("fbStatusText").textContent = "⚡ 秒答掌握 (q=5)";
        $("fbNextReview").textContent = `${rec.interval}天后复习 (${rec.dueDate.slice(5)} · EF ${rec.ef.toFixed(2)})`;
      } else if (quality === 4) {
        $("fbStatusText").textContent = "✅ 清晰回忆 (q=4)";
        $("fbNextReview").textContent = `${rec.interval}天后复习 (${rec.dueDate.slice(5)} · EF ${rec.ef.toFixed(2)})`;
      } else {
        $("fbStatusText").textContent = "👍 勉强想起 (q=3)";
        $("fbNextReview").textContent = `${rec.interval}天后复习 (${rec.dueDate.slice(5)} · EF ${rec.ef.toFixed(2)})`;
      }
    } else {
      fbHeader.className = "fb-header err";
      $("fbStatusText").textContent = "🔁 记错了 · 已加入本轮回炉";
      $("fbNextReview").textContent = `SM-2 重置 · 明日必复现 (EF ${rec.ef.toFixed(2)})`;
    }

    // 近 10 年重点词义高亮框
    const keyBox = $("fbKey10Box");
    if (w.k10 && w.km) {
      keyBox.classList.remove("hidden");
      $("fbKey10Tag").textContent = w.fu
        ? "⚡ 近10年考研必考·熟词僻义"
        : "🔥 近10年考研高频重点词义";
      $("fbYearsPills").innerHTML = (w.yrs || [])
        .map((y) => `<span class="yr-pill">${y}</span>`)
        .join("");
      $("fbKey10Meaning").textContent = w.km;
      $("fbKey10Tip").textContent = w.tip || "";
    } else {
      keyBox.classList.add("hidden");
    }

    // 完整大纲释义
    $("fbFullMeaning").textContent = w.m || w.qm;

    // 考研常考搭配
    const phBox = $("fbPhrasesBox");
    if (w.ph && w.ph.length > 0) {
      phBox.classList.remove("hidden");
      $("fbPhrasesList").innerHTML = w.ph
        .map(
          ([en, cn]) =>
            `<div class="phrase-row"><span class="phrase-en">${escapeHtml(en)}</span><span class="phrase-cn">${escapeHtml(cn)}</span></div>`
        )
        .join("");
    } else {
      phBox.classList.add("hidden");
    }

    $("quizNextBtn").textContent = session.queue.length === 0 ? "完成本轮挑战 🏆" : "下一题 →";
    fbCard.classList.remove("hidden");

    // 平滑滚至解析可见
    setTimeout(() => {
      fbCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 60);
  }

  function finishSession() {
    const mode = session.mode;
    const count = session.completedCount;
    const acc = session.firstTryTotal > 0 ? Math.round((session.firstTryCorrect / session.firstTryTotal) * 100) : 100;
    const durationSec = Math.max(1, Math.round((Date.now() - session.startedAt) / 1000));

    // 若是每日主任务（或已清完今日任务），记录今日打卡成功
    const remainingPlan = SM2.buildDailyQueue(allWords, state.progress, state.settings, todayStr);
    if (mode === "daily" || remainingPlan.queue.length === 0) {
      const prev = state.checkins[todayStr] || { studied: 0, correct: 0, totalAnswers: 0, durationSec: 0 };
      state.checkins[todayStr] = {
        completed: true,
        studied: prev.studied + count,
        correct: state.todayLog.correct,
        totalAnswers: state.todayLog.answered,
        durationSec: prev.durationSec + durationSec,
      };
      VocabStore.saveState(state);
    }

    const streak = VocabStore.calculateStreak(state.checkins, todayStr);
    $("quizOverlay").classList.add("hidden");
    document.body.style.overflow = "";
    session = null;

    $("celebTitle").textContent = mode === "daily" ? "🎉 今日打卡成功！" : "⚡ 冲刺巩固完成！";
    $("celebSub").textContent =
      mode === "daily"
        ? "所有单词已按 SM-2 记忆曲线精准排期，明日记得准时来复习"
        : "额外巩固已同步写入你的个人 SM-2 记忆曲线";
    $("celebCount").textContent = count;
    $("celebAcc").textContent = `${acc}%`;
    $("celebStreak").textContent = `${streak}天`;
    $("completeModal").classList.remove("hidden");

    renderAll();
  }

  // ==================== Tab 2: 6603 词库检索 ====================
  function filterDictWords() {
    const q = dictQuery.trim().toLowerCase();
    const favSet = new Set(state.favorites);
    dictFiltered = allWords.filter((w) => {
      const rec = state.progress[w.id];
      if (dictFilter === "core_10y" && !w.k10) return false;
      if (dictFilter === "fu" && !w.fu) return false;
      if (dictFilter === "wrong" && !(rec && rec.lapses > 0)) return false;
      if (dictFilter === "fav" && !favSet.has(w.id)) return false;
      if (dictFilter === "mastered" && !(rec && rec.status === "mastered")) return false;

      if (q) {
        return (
          w.w.toLowerCase().includes(q) ||
          (w.qm && w.qm.toLowerCase().includes(q)) ||
          (w.m && w.m.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }

  function renderDict(reset = true) {
    if (reset) {
      filterDictWords();
      dictRenderedCount = 0;
      $("dictWordList").innerHTML = "";
    }

    $("dictResultCount").textContent = `共 ${dictFiltered.length.toLocaleString()} 个词条`;
    const canPracticeSubset = (dictFilter === "wrong" || dictFilter === "fav" || dictFilter === "fu") && dictFiltered.length > 0;
    $("practiceFilteredBtn").classList.toggle("hidden", !canPracticeSubset);

    if (dictFiltered.length === 0) {
      $("dictWordList").innerHTML = `
        <div class="card" style="text-align:center;color:var(--text-2);padding:28px 16px;">
          暂无符合条件的词条
        </div>
      `;
      $("dictLoadMoreBtn").classList.add("hidden");
      return;
    }

    const slice = dictFiltered.slice(dictRenderedCount, dictRenderedCount + DICT_PAGE_SIZE);
    const html = slice
      .map((w) => {
        const rec = state.progress[w.id];
        const badges = [];
        if (w.k10) badges.push(`<span class="mini-tag tag-10y">近10年重点</span>`);
        if (w.fu) badges.push(`<span class="mini-tag tag-fu">熟词僻义</span>`);
        if (rec) {
          if (rec.status === "mastered") badges.push(`<span class="mini-tag tag-mastered">已掌握</span>`);
          else if (rec.lapses > 0) badges.push(`<span class="mini-tag tag-wrong">错${rec.lapses}次</span>`);
          else badges.push(`<span class="mini-tag tag-learning">间隔${rec.interval}天</span>`);
        }
        return `
          <div class="word-item" data-word-id="${w.id}">
            <div class="wi-top">
              <span class="wi-word">${escapeHtml(w.w)}</span>
              <div class="wi-badges">${badges.join("")}</div>
            </div>
            <div class="wi-meaning ${w.k10 ? "highlight-10y" : ""}">${escapeHtml(w.k10 ? w.km : w.qm)}</div>
          </div>
        `;
      })
      .join("");

    $("dictWordList").insertAdjacentHTML("beforeend", html);
    dictRenderedCount += slice.length;
    $("dictLoadMoreBtn").classList.toggle("hidden", dictRenderedCount >= dictFiltered.length);
  }

  function openWordDetail(wordId) {
    const w = wordById[wordId];
    if (!w) return;
    detailWordObj = w;
    const rec = state.progress[w.id];

    $("detailWord").textContent = w.w;
    $("detailFavBtn").textContent = isFavorite(w.id) ? "★" : "☆";
    $("detailFavBtn").style.color = isFavorite(w.id) ? "var(--gold)" : "";

    const badges = [];
    if (w.pos && w.pos !== "other") badges.push(`<span class="mini-tag tag-learning">${w.pos}.</span>`);
    if (w.k10) badges.push(`<span class="mini-tag tag-10y">🔥 近10年考研高频</span>`);
    if (w.fu) badges.push(`<span class="mini-tag tag-fu">⚡ 熟词僻义</span>`);
    if (w.pg > 0) badges.push(`<span class="mini-tag" style="background:var(--surface-2);color:var(--text-2);">红宝书 P.${w.pg}</span>`);
    $("detailBadges").innerHTML = badges.join("");

    let bodyHtml = "";
    if (w.k10 && w.km) {
      const yrsHtml = (w.yrs || []).map((y) => `<span class="yr-pill">${y}</span>`).join("");
      bodyHtml += `
        <div class="key10-box">
          <div class="key10-title-row">
            <span class="key10-tag">${w.fu ? "⚡ 近10年熟词僻义核心考义" : "🔥 近10年考研重点词义"}</span>
            <div class="years-pills">${yrsHtml}</div>
          </div>
          <div class="key10-meaning">${escapeHtml(w.km)}</div>
          <div class="key10-tip">${escapeHtml(w.tip || "")}</div>
        </div>
      `;
    }

    bodyHtml += `
      <div class="fb-section">
        <div class="fb-sec-label">完整考研大纲释义</div>
        <div class="fb-full-meaning">${escapeHtml(w.m || w.qm)}</div>
      </div>
    `;

    if (w.ph && w.ph.length > 0) {
      bodyHtml += `
        <div class="fb-section">
          <div class="fb-sec-label">考研高频搭配</div>
          <div class="fb-phrases-list">
            ${w.ph.map(([en, cn]) => `<div class="phrase-row"><span class="phrase-en">${escapeHtml(en)}</span><span class="phrase-cn">${escapeHtml(cn)}</span></div>`).join("")}
          </div>
        </div>
      `;
    }

    if (rec && rec.total > 0) {
      const ret = SM2.estimateRetention(rec, todayStr);
      const statusMap = { mastered: "已彻底掌握", review: "长期巩固中", learning: "近期学习中", new: "未开始" };
      bodyHtml += `
        <div class="sm2-status-box">
          <div>记忆状态：<strong>${statusMap[rec.status] || rec.status}</strong></div>
          <div>当前留存率：<strong>${ret}%</strong></div>
          <div>下次复习：<strong>${rec.dueDate || "--"}</strong></div>
          <div>易度因子 EF：<strong>${rec.ef.toFixed(2)}</strong></div>
          <div>复习间隔：<strong>${rec.interval} 天</strong></div>
          <div>作答统计：<strong>对${rec.correct} / 错${rec.lapses}</strong></div>
        </div>
      `;
    } else {
      bodyHtml += `
        <div class="sm2-status-box">
          <div style="grid-column:span 2;">尚未加入 SM-2 记忆曲线，将在每日打卡挑战中自动安排学习。</div>
        </div>
      `;
    }

    $("detailBody").innerHTML = bodyHtml;
    $("wordDetailModal").classList.remove("hidden");
  }

  // ==================== Tab 3: 曲线与打卡日历 ====================
  function renderStats() {
    const streak = VocabStore.calculateStreak(state.checkins, todayStr);
    let mastered = 0, learning = 0, retSum = 0, retCount = 0;

    for (const id in state.progress) {
      const rec = state.progress[id];
      if (!rec || rec.total === 0) continue;
      if (rec.status === "mastered") mastered++;
      else learning++;
      retSum += SM2.estimateRetention(rec, todayStr);
      retCount++;
    }

    $("statStreak").textContent = streak;
    $("statMastered").textContent = mastered;
    $("statLearning").textContent = learning;
    $("statRetention").textContent = retCount > 0 ? `${Math.round(retSum / retCount)}%` : "--%";

    renderCalendar();
  }

  function renderCalendar() {
    $("calendarMonthTitle").textContent = `${calYear}年${calMonth + 1}月 打卡日历`;
    const firstDay = new Date(calYear, calMonth, 1).getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const cells = [];

    for (let i = 0; i < firstDay; i++) {
      cells.push(`<div class="cal-cell empty"></div>`);
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const isChecked = Boolean(state.checkins[ds] && state.checkins[ds].completed);
      const isToday = ds === todayStr;
      const cls = `cal-cell${isChecked ? " checked" : ""}${isToday ? " today" : ""}`;
      cells.push(`<div class="${cls}">${d}</div>`);
    }

    $("calendarGrid").innerHTML = cells.join("");
    const totalCheckins = Object.values(state.checkins).filter((c) => c && c.completed).length;
    $("calTotalCheckins").textContent = `累计打卡 ${totalCheckins} 天`;
  }

  // ==================== Tab 4: 设置同步 ====================
  function syncSettingsUI() {
    $("setDailyNew").value = String(state.settings.dailyNewLimit);
    $("setDailyReview").value = String(state.settings.dailyReviewLimit);
    $("setQuizMode").value = state.settings.quizMode;
    $("setAutoSpeak").checked = Boolean(state.settings.autoSpeak);
    $("setAccent").value = state.settings.accent;
  }

  // ==================== 事件绑定 ====================
  function bindEvents() {
    // 底部导航切换
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b === btn));
        document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${target}`));
        if (target === "home") renderHome();
        if (target === "dict") renderDict(true);
        if (target === "stats") renderStats();
      });
    });

    // 深色模式切换
    $("themeToggleBtn").addEventListener("click", () => {
      const isDark = document.body.classList.toggle("dark");
      $("themeToggleBtn").textContent = isDark ? "☀️" : "🌙";
      localStorage.setItem("kaoyan_theme", isDark ? "dark" : "light");
    });

    // 开始挑战 & 加练
    $("startChallengeBtn").addEventListener("click", () => {
      const mode = $("startChallengeBtn").dataset.mode || "daily";
      startChallenge(mode);
    });
    $("bonusSprintBtn").addEventListener("click", () => startChallenge("bonus"));

    // 词书轨道切换
    $("trackGrid").addEventListener("click", (e) => {
      const chip = e.target.closest(".track-chip");
      if (!chip) return;
      state.settings.track = chip.dataset.track;
      VocabStore.saveState(state);
      renderHome();
      showToast(`已切换轨道：${TRACK_NAMES[state.settings.track]}`);
    });

    // 选择题交互
    $("quizCloseBtn").addEventListener("click", closeQuiz);
    $("quizSpeakBtn").addEventListener("click", () => {
      if (session?.currentItem) speakWord(session.currentItem.word.w);
    });
    $("quizFavBtn").addEventListener("click", () => {
      if (!session?.currentItem) return;
      const fav = toggleFavorite(session.currentItem.word.id);
      $("quizFavBtn").textContent = fav ? "★" : "☆";
      $("quizFavBtn").style.color = fav ? "var(--gold)" : "";
    });

    $("quizOptions").addEventListener("click", (e) => {
      const btn = e.target.closest(".option-btn");
      if (!btn || btn.disabled) return;
      handleOptionSelect(Number(btn.dataset.idx), false);
    });

    $("quizHintBtn").addEventListener("click", () => {
      if (!session?.currentItem || session.answered) return;
      const ph = session.currentItem.word.ph;
      if (!ph || !ph.length) return;
      session.usedHint = true;
      const [en, cn] = ph[0];
      $("quizHintBanner").textContent = `💡 搭配线索：${en}（提示已记录，SM-2 将适当缩短间隔）`;
      $("quizHintBanner").classList.remove("hidden");
    });

    $("quizDontKnowBtn").addEventListener("click", () => handleOptionSelect(-1, true));
    $("quizNextBtn").addEventListener("click", loadNextQuestion);

    // 键盘快捷键（便于桌面端快速刷题与调试）
    document.addEventListener("keydown", (e) => {
      if (!session) return;
      if (!session.answered) {
        if (["1", "2", "3", "4"].includes(e.key)) {
          handleOptionSelect(Number(e.key) - 1, false);
        } else if (e.key.toLowerCase() === "r") {
          speakWord(session.currentItem.word.w);
        }
      } else if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        loadNextQuestion();
      }
    });

    // 打卡成功弹窗
    $("celebDoneBtn").addEventListener("click", () => $("completeModal").classList.add("hidden"));
    $("celebBonusBtn").addEventListener("click", () => {
      $("completeModal").classList.add("hidden");
      startChallenge("bonus");
    });

    // 词库搜索与筛选
    let searchTimer = null;
    $("dictSearchInput").addEventListener("input", (e) => {
      dictQuery = e.target.value;
      $("dictClearBtn").classList.toggle("hidden", !dictQuery);
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => renderDict(true), 120);
    });
    $("dictClearBtn").addEventListener("click", () => {
      dictQuery = "";
      $("dictSearchInput").value = "";
      $("dictClearBtn").classList.add("hidden");
      renderDict(true);
    });
    $("dictFilterRow").addEventListener("click", (e) => {
      const pill = e.target.closest(".filter-pill");
      if (!pill) return;
      dictFilter = pill.dataset.filter;
      document.querySelectorAll(".filter-pill").forEach((p) => p.classList.toggle("active", p === pill));
      renderDict(true);
    });
    $("dictLoadMoreBtn").addEventListener("click", () => renderDict(false));
    $("dictWordList").addEventListener("click", (e) => {
      const item = e.target.closest(".word-item");
      if (!item) return;
      openWordDetail(Number(item.dataset.wordId));
    });
    $("practiceFilteredBtn").addEventListener("click", () => {
      if (dictFiltered.length > 0) startChallenge("custom", dictFiltered);
    });

    // 单词详情抽屉
    $("detailCloseBtn").addEventListener("click", () => $("wordDetailModal").classList.add("hidden"));
    $("wordDetailModal").addEventListener("click", (e) => {
      if (e.target === $("wordDetailModal")) $("wordDetailModal").classList.add("hidden");
    });
    $("detailSpeakBtn").addEventListener("click", () => {
      if (detailWordObj) speakWord(detailWordObj.w);
    });
    $("detailFavBtn").addEventListener("click", () => {
      if (!detailWordObj) return;
      const fav = toggleFavorite(detailWordObj.id);
      $("detailFavBtn").textContent = fav ? "★" : "☆";
      $("detailFavBtn").style.color = fav ? "var(--gold)" : "";
      renderDict(true);
    });

    // 打卡日历翻月
    $("calPrevBtn").addEventListener("click", () => {
      calMonth--;
      if (calMonth < 0) { calMonth = 11; calYear--; }
      renderCalendar();
    });
    $("calNextBtn").addEventListener("click", () => {
      calMonth++;
      if (calMonth > 11) { calMonth = 0; calYear++; }
      renderCalendar();
    });

    // 设置项保存
    const saveSettings = () => {
      state.settings.dailyNewLimit = Number($("setDailyNew").value);
      state.settings.dailyReviewLimit = Number($("setDailyReview").value);
      state.settings.quizMode = $("setQuizMode").value;
      state.settings.autoSpeak = $("setAutoSpeak").checked;
      state.settings.accent = $("setAccent").value;
      VocabStore.saveState(state);
      renderHome();
      showToast("学习计划已更新 ✓");
    };
    ["setDailyNew", "setDailyReview", "setQuizMode", "setAutoSpeak", "setAccent"].forEach((id) => {
      $(id).addEventListener("change", saveSettings);
    });

    // 导出 / 导入 / 重置
    $("exportDataBtn").addEventListener("click", () => {
      const json = VocabStore.exportBackupJson(state);
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `kaoyan-vocab-backup-${todayStr}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast("已导出学习进度备份 📤");
    });

    $("importDataBtn").addEventListener("click", () => $("importFileInput").click());
    $("importFileInput").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          state = VocabStore.importBackupJson(String(reader.result));
          syncSettingsUI();
          renderAll();
          showToast("学习进度已恢复 ✓");
        } catch (err) {
          showToast(`导入失败：${err.message}`);
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });

    $("resetProgressBtn").addEventListener("click", () => {
      if (!confirm("确定要清空所有 SM-2 记忆记录、错题本与打卡日历吗？此操作不可撤销（建议先导出备份）。")) return;
      state = VocabStore.resetAll();
      syncSettingsUI();
      renderAll();
      showToast("所有学习记录已清空");
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
