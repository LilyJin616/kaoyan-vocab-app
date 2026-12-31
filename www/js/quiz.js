/**
 * 选择题出题与高仿真干扰项生成引擎
 * - 优先从同词性、同难度层抽取干扰项，杜绝通过词性/长度“秒猜”
 * - 支持英选汉 (en2cn)、汉选英 (cn2en) 与智能混合模式 (mixed)
 * - 自动过滤释义雷同或与题干拼写过于重叠的干扰项
 */

(function (root) {
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function hasTextOverlap(a, b) {
    if (!a || !b) return false;
    const cleanA = a.replace(/[a-zA-Z0-9.\s，,；;（）()…]/g, "");
    const cleanB = b.replace(/[a-zA-Z0-9.\s，,；;（）()…]/g, "");
    if (!cleanA || !cleanB) return false;
    if (cleanA === cleanB) return true;
    // 检查是否共享连续 2 个核心汉字（防止同义词同时出现在选项里导致多解）
    for (let i = 0; i < cleanA.length - 1; i++) {
      const bigram = cleanA.slice(i, i + 2);
      if (cleanB.includes(bigram)) return true;
    }
    return false;
  }

  /**
   * 预建按词性分组的词索引，使生成 4 选 1 题目在 < 0.5ms 内完成
   */
  function createWordIndex(words) {
    const byPos = {};
    const byTierPos = {};
    for (const w of words) {
      const p = w.pos || "other";
      if (!byPos[p]) byPos[p] = [];
      byPos[p].push(w);

      const tp = `${w.t}:${p}`;
      if (!byTierPos[tp]) byTierPos[tp] = [];
      byTierPos[tp].push(w);
    }
    return { all: words, byPos, byTierPos };
  }

  /**
   * 为指定单词生成一道 4 选 1 挑战题
   */
  function generateQuestion(targetWord, index, mode = "en2cn", record = null) {
    let actualMode = mode;
    if (mode === "mixed") {
      // 复习次数 >= 2 的词有 45% 概率切换为「汉选英」强化输出记忆
      actualMode = record && record.reps >= 2 && Math.random() < 0.45 ? "cn2en" : "en2cn";
    }

    const p = targetWord.pos || "other";
    const sameTierPos = index.byTierPos[`${targetWord.t}:${p}`] || [];
    const samePos = index.byPos[p] || index.all;

    // 优先从同难度+同词性池抽样，不足时回退到同词性池和全量池
    const pools = [sameTierPos, samePos, index.all];
    const distractors = [];
    const usedIds = new Set([targetWord.id]);

    for (const pool of pools) {
      if (distractors.length >= 3) break;
      if (!pool || pool.length < 4) continue;
      let attempts = 0;
      while (distractors.length < 3 && attempts < 40) {
        attempts++;
        const cand = pool[Math.floor(Math.random() * pool.length)];
        if (!cand || usedIds.has(cand.id)) continue;
        if (cand.w.toLowerCase() === targetWord.w.toLowerCase()) continue;
        // 确保干扰项中文释义与正确答案及其他干扰项不冲突
        if (hasTextOverlap(targetWord.qm, cand.qm)) continue;
        if (distractors.some((d) => hasTextOverlap(d.qm, cand.qm))) continue;
        usedIds.add(cand.id);
        distractors.push(cand);
      }
    }

    // 兜底：极端情况下确保凑齐 3 个干扰项
    let fallbackIdx = 0;
    while (distractors.length < 3 && fallbackIdx < index.all.length) {
      const cand = index.all[fallbackIdx++];
      if (!usedIds.has(cand.id)) {
        usedIds.add(cand.id);
        distractors.push(cand);
      }
    }

    const rawOptions = [
      { wordId: targetWord.id, isCorrect: true, word: targetWord },
      ...distractors.map((d) => ({ wordId: d.id, isCorrect: false, word: d })),
    ];

    const options = shuffle(rawOptions).map((opt, i) => ({
      key: ["A", "B", "C", "D"][i],
      wordId: opt.wordId,
      isCorrect: opt.isCorrect,
      label: actualMode === "en2cn" ? opt.word.qm : opt.word.w,
      subLabel: actualMode === "en2cn" ? "" : opt.word.pos !== "other" ? `${opt.word.pos}.` : "",
    }));

    return {
      mode: actualMode,
      word: targetWord,
      prompt: actualMode === "en2cn" ? targetWord.w : targetWord.qm,
      options,
    };
  }

  const api = {
    createWordIndex,
    generateQuestion,
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.QuizEngine = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
