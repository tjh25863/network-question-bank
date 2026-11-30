(function () {
  "use strict";

  const byId = id => document.getElementById(id);
  const chapters = ["其他考点", "计算机网络概述", "网络结构与协议", "物理层与数据通信", "数据链路层", "局域网", "网络层", "传输层", "应用层"];
  const types = { single: "单选", multi: "多选", judge: "判断", fill: "填空", term: "名词解释", recall: "回忆摘录" };
  const scopeLabels = { security: "网络安全 · 不考", "out-of-scope": "课件未覆盖" };
  const datedQuestions = window.datedQuestions || [];
  const datedSources = [...new Set(datedQuestions.map(question => question.source))].reverse();
  const banks = {
    exam: { name: "历年试卷", questions: [...datedSources.flatMap(source => datedQuestions.filter(question => question.source === source)), ...(window.undatedQuestions || [])] },
    practice: { name: "原创练习", questions: window.practiceQuestions || [] }
  };
  const viewTitles = { all: "全部题目", wrong: "错题复习", saved: "收藏题目" };
  const statusLabels = { correct: "答对", wrong: "答错", unseen: "未作答" };
  const storageKey = "network-question-bank:v1";
  const progress = loadProgress();
  const filters = { exam: freshFilters(), practice: freshFilters() };
  let bank = "exam";
  let current = [];
  let revealed = false;
  let retrying = false;

  function freshFilters() {
    return { chapter: "all", source: "all", scope: "all", type: "all", view: "all", query: "", index: 0 };
  }

  function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }

  function button(label, classes, action, disabled = false) {
    const node = element("button", `button ${classes}`, label);
    node.type = "button";
    node.disabled = disabled;
    node.addEventListener("click", action);
    return node;
  }

  function loadProgress() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved && saved.attempts && Array.isArray(saved.bookmarks)) {
        const attempts = {};
        for (const { questions } of Object.values(banks)) {
          for (const question of questions) {
            const savedAttempt = restoreAttempt(question, saved.attempts[question.id]);
            if (savedAttempt) attempts[question.id] = savedAttempt;
          }
        }
        return { attempts, bookmarks: new Set(saved.bookmarks) };
      }
    } catch {
      return { attempts: {}, bookmarks: new Set() };
    }
    return { attempts: {}, bookmarks: new Set() };
  }

  function restoreAttempt(question, attempt) {
    if (!attempt || question.answer == null || question.revision !== attempt.revision) return null;
    const { given, status } = attempt;
    const optionIndex = index => Number.isInteger(index) && index >= 0 && index < question.options.length;
    switch (question.type) {
      case "term":
        return typeof given === "string" && (status === "correct" || status === "wrong") ? attempt : null;
      case "judge":
        if (typeof given !== "boolean") return null;
        break;
      case "single":
        if (!optionIndex(given)) return null;
        break;
      case "multi":
        if (!Array.isArray(given) || !given.length || !given.every(optionIndex)) return null;
        break;
      case "fill":
        if (!Array.isArray(given) || given.length !== question.answer.length) return null;
        if (!given.every(value => typeof value === "string")) return null;
        break;
      default:
        return null;
    }
    return { ...attempt, status: matches(question, given) ? "correct" : "wrong" };
  }

  function saveProgress() {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ attempts: progress.attempts, bookmarks: [...progress.bookmarks] }));
    } catch {
      document.querySelector(".site-footer span:last-child").textContent = "当前浏览器仅保留本次练习进度";
    }
  }

  function normalize(text) {
    return String(text).normalize("NFKC").toLowerCase().trim().replace(/[－−–]/gu, "-").replace(/[\s_]/gu, "").replace(/[。;、]+$/u, "");
  }

  function fillMatches(question, values) {
    const accepts = question.answer.map(aliases => aliases.map(normalize));
    const inputs = values.map(normalize);
    const groups = question.unordered === true ? [accepts.map((_, index) => index)] : (question.unordered || []);
    const grouped = new Set(groups.flat());
    if (!accepts.every((aliases, index) => grouped.has(index) || aliases.includes(inputs[index]))) return false;
    function matchGroup(indices, unused) {
      if (!indices.length) return true;
      const [first, ...rest] = indices;
      return unused.some(candidate => accepts[first].includes(inputs[candidate]) && matchGroup(rest, unused.filter(index => index !== candidate)));
    }
    return groups.every(indices => matchGroup(indices, indices));
  }

  function matches(question, given) {
    if (question.type === "fill") return fillMatches(question, given);
    if (question.type === "multi") return question.answer.length === given.length && question.answer.every(answer => given.includes(answer));
    return question.answer === given;
  }

  function updateFilter(name, value) {
    const state = filters[bank];
    if (state[name] === value) return;
    state[name] = value;
    state.index = 0;
    render();
  }

  function chooseBank(next) {
    bank = next;
    byId("search").value = filters[bank].query;
    renderSources();
    renderScopes();
    render();
  }

  function renderSources() {
    const field = byId("source-field");
    field.hidden = bank !== "exam";
    byId("source-details").hidden = field.hidden;
    if (field.hidden) return;
    const names = [...new Set(banks.exam.questions.map(question => question.source))];
    byId("source").replaceChildren(new Option("全部试卷", "all"), ...names.map(name => new Option(name, name)));
    byId("source").value = filters.exam.source;
  }

  function renderScopes() {
    const questions = banks[bank].questions;
    const flagged = Object.entries(scopeLabels).filter(([scope]) => questions.some(question => question.scope === scope));
    byId("scope-field").hidden = flagged.length === 0;
    byId("scope").replaceChildren(new Option("全部范围", "all"), new Option("仅课件覆盖", "course"), ...flagged.map(([scope, label]) => new Option(label, scope)));
    byId("scope").value = filters[bank].scope;
  }

  function filteredQuestions() {
    const state = filters[bank];
    const words = state.query.trim().split(/\s+/u).map(normalize).filter(Boolean);
    return banks[bank].questions.filter(question => {
      if (state.chapter !== "all" && question.chapter !== state.chapter) return false;
      if (state.type !== "all" && question.type !== state.type) return false;
      if (state.source !== "all" && question.source !== state.source) return false;
      if (state.scope !== "all" && state.scope !== (question.scope || "course")) return false;
      if (state.view === "wrong" && progress.attempts[question.id]?.status !== "wrong") return false;
      if (state.view === "saved" && !progress.bookmarks.has(question.id)) return false;
      if (!words.length) return true;
      const searchable = normalize([question.prompt, ...(question.options || []), question.source, question.ref, chapters[question.chapter], scopeLabels[question.scope], question.basis].join(" "));
      return words.every(word => searchable.includes(word));
    });
  }

  function renderChapters() {
    const questions = banks[bank].questions;
    const state = filters[bank];
    const chapterButtons = [];
    for (const code of ["all", 1, 2, 3, 4, 5, 6, 7, 8, 0]) {
      const count = code === "all" ? questions.length : questions.filter(question => question.chapter === code).length;
      if (!count && code === 0) continue;
      const node = element("button", "chapter-button");
      node.type = "button";
      node.setAttribute("aria-pressed", String(code === state.chapter));
      node.addEventListener("click", () => updateFilter("chapter", code));
      const title = element("span");
      if (code > 0) title.append(element("b", "", String(code).padStart(2, "0")));
      title.append(code === "all" ? "全部章节" : chapters[code]);
      node.append(title, element("span", "", count));
      chapterButtons.push(node);
    }
    replaceControls(byId("chapters"), chapterButtons);
  }

  function renderTypes() {
    const available = new Set(banks[bank].questions.map(question => question.type));
    const buttons = [["all", "全部题型"], ...Object.entries(types).filter(([key]) => available.has(key))];
    const nodes = buttons.map(([key, label]) => {
      const node = element("button", "", label);
      node.type = "button";
      node.setAttribute("aria-pressed", String(key === filters[bank].type));
      node.addEventListener("click", () => updateFilter("type", key));
      return node;
    });
    replaceControls(byId("types"), nodes);
  }

  function replaceControls(container, children) {
    const focusedIndex = [...container.children].indexOf(document.activeElement);
    container.replaceChildren(...children);
    if (focusedIndex >= 0) children[focusedIndex]?.focus({ preventScroll: true });
  }

  function render() {
    const state = filters[bank];
    revealed = false;
    retrying = false;
    current = filteredQuestions();
    state.index = Math.max(0, Math.min(state.index, current.length - 1));
    for (const [key, data] of Object.entries(banks)) {
      byId(`bank-${key}`).setAttribute("aria-current", String(key === bank));
      byId(`${key}-count`).textContent = `${data.questions.length} 题`;
    }
    for (const node of byId("views").querySelectorAll("button")) {
      node.setAttribute("aria-pressed", String(node.dataset.view === state.view));
    }
    byId("exercise-title").textContent = viewTitles[state.view];
    updateResultCount();
    renderChapters();
    renderTypes();
    renderQuestion();
  }

  function updateResultCount() {
    const attempted = current.filter(question => progress.attempts[question.id]).length;
    const state = filters[bank];
    const chapterName = state.chapter === "all" ? "" : ` · ${chapters[state.chapter]}`;
    byId("result-count").textContent = `${current.length} 题 · 已作答 ${attempted}${chapterName}`;
  }

  function resetFilters() {
    const view = filters[bank].view;
    filters[bank] = { ...freshFilters(), view };
    byId("search").value = "";
    renderSources();
    renderScopes();
    render();
  }

  function renderEmpty() {
    const state = filters[bank];
    const hasFilter = state.chapter !== "all" || state.type !== "all" || state.source !== "all" || state.scope !== "all" || state.query.trim();
    const empty = element("div", "empty-card");
    const message = hasFilter ? "试试清除筛选，或换个关键词。" : { all: "题库数据加载失败，请重新打开页面。", wrong: "答错的题目会出现在这里。", saved: "点击题目上的收藏按钮，即可稍后复习。" }[state.view];
    empty.append(element("h3", "", hasFilter ? "未找到匹配的题目" : { all: "暂无题目", wrong: "暂无错题", saved: "暂无收藏" }[state.view]), element("p", "", message));
    if (hasFilter) empty.append(button("清除筛选", "button-outline", resetFilters));
    byId("question-area").replaceChildren(empty);
  }

  function questionTitle(prompt) {
    const title = element("h3", "question-title");
    title.id = "question-title";
    title.tabIndex = -1;
    const parts = prompt.split("[[blank]]");
    parts.forEach((part, index) => {
      title.append(part);
      if (index < parts.length - 1) title.append(element("span", "blank-mark", `空 ${index + 1}`));
    });
    return title;
  }

  function makeBookmark(question) {
    const node = button("", "button-outline", () => {
      if (progress.bookmarks.has(question.id)) progress.bookmarks.delete(question.id);
      else progress.bookmarks.add(question.id);
      saveProgress();
      if (filters[bank].view === "saved") {
        render();
        byId("question-title")?.focus({ preventScroll: true });
        return;
      }
      sync();
    });
    function sync() {
      const saved = progress.bookmarks.has(question.id);
      const glyph = element("span", "bookmark-glyph", saved ? "★" : "☆");
      glyph.setAttribute("aria-hidden", "true");
      const label = saved ? "已收藏" : "收藏";
      node.replaceChildren(glyph, element("span", "", label));
      node.setAttribute("aria-pressed", String(saved));
      node.setAttribute("aria-label", saved ? "取消收藏" : "收藏此题");
    }
    sync();
    return node;
  }

  function answerForm(question, selected, showFeedback) {
    const form = element("form");
    const gradable = question.answer !== null && question.answer !== undefined;
    const locked = Boolean(showFeedback && (question.type !== "term" || selected?.status));
    const formInputs = [];
    const actions = element("div", "answer-actions");
    const error = element("span", "sr-only");
    error.setAttribute("role", "alert");

    if (question.options?.length || question.type === "judge") {
      const options = question.type === "judge" ? ["正确", "错误"] : question.options;
      const group = element("fieldset", "answer-options");
      const instruction = !gradable ? "原卷选项" : question.type === "multi" ? "选择所有符合题意的选项" : "选择一个选项";
      group.append(element("legend", "sr-only", instruction));
      for (const [index, text] of options.entries()) {
        const option = element("label", "answer-option");
        const value = question.type === "judge" ? index === 0 : index;
        const input = element("input", "sr-only");
        input.type = question.type === "multi" ? "checkbox" : "radio";
        input.name = "answer";
        input.value = String(value);
        input.disabled = locked || !gradable;
        input.checked = question.type === "multi" ? (selected?.given || []).includes(value) : selected?.given === value;
        const correct = gradable && (question.type === "multi" ? question.answer.includes(value) : question.answer === value);
        if (showFeedback && correct) option.classList.add("is-correct");
        if (showFeedback && selected?.status && input.checked && !correct) option.classList.add("is-incorrect");
        const marker = element("span", "option-marker", String.fromCharCode(65 + index));
        marker.setAttribute("aria-hidden", "true");
        option.append(input, marker, element("span", "", text));
        group.append(option);
        formInputs.push(input);
      }
      form.append(group);
    }

    if (question.type === "fill" && gradable) {
      const fields = element("div", "fill-fields");
      question.answer.forEach((_, index) => {
        const label = element("label", "fill-field", `第 ${index + 1} 空`);
        const input = element("input");
        input.type = "text";
        input.autocomplete = "off";
        input.spellcheck = false;
        input.value = selected?.given?.[index] || "";
        input.disabled = locked;
        label.append(input);
        fields.append(label);
        formInputs.push(input);
      });
      form.append(fields);
    }

    if (question.type === "term" && gradable) {
      const label = element("label", "fill-field", "写下你的解释（可选）");
      const input = element("textarea", "term-field");
      input.value = selected?.given || "";
      input.disabled = locked;
      label.append(input);
      form.append(label);
      formInputs.push(input);
    }

    function submittedValue() {
      if (question.type === "fill") return formInputs.map(input => input.value.trim());
      if (question.type === "term") return formInputs[0].value.trim();
      const selectedValues = formInputs.filter(input => input.checked).map(input => input.value);
      if (question.type === "multi") return selectedValues.map(Number);
      if (!selectedValues.length) return null;
      return question.type === "judge" ? selectedValues[0] === "true" : Number(selectedValues[0]);
    }

    function record(given, correct) {
      progress.attempts[question.id] = { given, status: correct ? "correct" : "wrong", revision: question.revision };
      saveProgress();
      revealed = true;
      retrying = false;
      renderQuestion("answer-feedback");
      updateResultCount();
    }

    function revealAnswer() {
      revealed = true;
      renderQuestion("answer-feedback", submittedValue());
    }

    if (gradable && question.type === "term" && showFeedback) {
      actions.append(button("记为答对", "button-primary", () => record(submittedValue(), true), locked));
      actions.append(button("记为答错", "button-outline", () => record(submittedValue(), false), locked));
    } else if (gradable && !showFeedback) {
      if (question.type !== "term") {
        const submit = element("button", "button button-primary", "提交答案");
        submit.type = "submit";
        actions.append(submit);
      }
      actions.append(button("查看答案与解析", question.type === "term" ? "button-primary" : "button-outline", revealAnswer));
    }

    if (showFeedback && gradable && (question.type !== "term" || selected?.status)) {
      actions.append(button("再做一次", "button-outline", () => {
        revealed = false;
        retrying = true;
        renderQuestion("question-title");
      }));
    }
    if (selected?.status === "correct" && filters[bank].view === "wrong") {
      actions.append(button("查看剩余错题", "button-primary", render));
    }

    form.addEventListener("submit", event => {
      event.preventDefault();
      if (showFeedback || !gradable || question.type === "term") return;
      const given = submittedValue();
      if (given === null || (Array.isArray(given) && (!given.length || given.some(value => value === "")))) {
        error.className = "notice";
        error.textContent = question.type === "fill" ? "请填写所有空格后再提交。" : "请选择答案后再提交。";
        (formInputs.find(input => !input.value) || formInputs[0])?.focus();
        return;
      }
      record(given, matches(question, given));
    });
    if (actions.childElementCount) form.append(actions);
    form.append(error);
    return form;
  }

  function answerLabel(question) {
    const { type, answer } = question;
    if (answer === null || answer === undefined) return "";
    if (type === "judge") return answer ? "正确" : "错误";
    if (type === "term") return answer;
    if (type === "fill") return answer.map(aliases => aliases[0]).join("；");
    const indices = type === "multi" ? answer : [answer];
    return indices.map(index => `${String.fromCharCode(65 + index)}. ${question.options[index]}`).join("；");
  }

  function makeFeedback(question, selected) {
    const status = selected?.status;
    const box = element("div", `feedback${status ? ` ${status}` : ""}`);
    box.id = "answer-feedback";
    box.tabIndex = -1;
    box.setAttribute("role", "region");
    box.setAttribute("aria-label", "答案与解析");
    if (status) box.append(element("strong", "feedback-status", statusLabels[status]));
    const answer = answerLabel(question);
    if (answer) box.append(element("h4", "", "参考答案"), element("p", "feedback-answer", answer));
    if (question.explanation && question.explanation !== answer) {
      box.append(element("h4", "", answer ? "详细解析" : "考点说明"), element("p", "", question.explanation));
    }
    if (question.basis) {
      const reference = element("p", "feedback-reference");
      reference.append(element("span", "", "核对依据"), question.basis);
      box.append(reference);
    }
    return box;
  }

  function renderQuestion(focusId, draft = null) {
    if (!current.length) return renderEmpty();
    const state = filters[bank];
    const question = current[state.index];
    const card = element("article", "question-card");
    card.setAttribute("aria-labelledby", "question-title");
    const header = element("div", "question-top");
    const tags = element("div", "question-tags");
    const scopeLabel = scopeLabels[question.scope];
    tags.append(element("span", "tag tag-type", types[question.type]));
    if (question.chapter || !scopeLabel) tags.append(element("span", "tag", question.chapter ? `第 ${question.chapter} 章 · ${chapters[question.chapter]}` : chapters[0]));
    if (scopeLabel) tags.append(element("span", `tag tag-scope ${question.scope}`, scopeLabel));
    if (question.answer == null) tags.append(element("span", "tag tag-note", "仅供参考"));
    const tools = element("div", "question-tools");
    tools.append(makeBookmark(question));
    header.append(tags, tools);
    const reference = [question.source, question.ref].filter(Boolean).join(" · ");
    card.append(header, element("p", "question-source", reference));
    if (scopeLabel && question.scopeNote) card.append(element("p", `scope-note ${question.scope}`, question.scopeNote));
    card.append(questionTitle(question.prompt));
    if (question.image) {
      const figure = element("figure", "question-figure");
      const image = element("img");
      image.alt = question.imageAlt || "原题配图";
      image.src = question.image;
      figure.append(image);
      card.append(figure);
    }
    const previousAttempt = retrying ? null : progress.attempts[question.id];
    const showFeedback = Boolean(revealed || previousAttempt || question.answer == null);
    const selected = previousAttempt || (draft !== null ? { given: draft } : null);
    card.append(answerForm(question, selected, showFeedback));
    if (question.note) card.append(element("p", "notice", question.note));
    if (showFeedback) card.append(makeFeedback(question, previousAttempt));

    const navigation = element("nav", "question-nav");
    navigation.setAttribute("aria-label", "题目导航");
    const previous = button("‹ 上一题", "button-outline", () => move(-1), state.index === 0);
    const next = button("下一题 ›", "button-primary", () => move(1), state.index === current.length - 1);
    const jump = button(`选题 · ${state.index + 1} / ${current.length}`, "button-text pagination-number", openJump);
    jump.setAttribute("aria-label", `选题，第 ${state.index + 1} 题，共 ${current.length} 题`);
    const navButtons = element("div", "question-navigation-buttons");
    navButtons.append(previous, next);
    navigation.append(jump, navButtons);
    card.append(navigation);
    byId("question-area").replaceChildren(card);
    if (focusId) byId(focusId)?.focus({ preventScroll: focusId === "question-title" });
  }

  function goTo(index) {
    const state = filters[bank];
    const nextId = current[index]?.id;
    revealed = false;
    retrying = false;
    if (state.view === "wrong") {
      current = filteredQuestions();
      const newIndex = current.findIndex(question => question.id === nextId);
      index = newIndex >= 0 ? newIndex : index;
      updateResultCount();
    }
    state.index = Math.max(0, Math.min(index, current.length - 1));
    renderQuestion("question-title");
    const title = byId("question-title");
    if (title?.getBoundingClientRect().top < 10) title.scrollIntoView({ block: "center" });
  }

  function move(direction) {
    goTo(filters[bank].index + direction);
  }

  function openJump() {
    const grid = byId("jump-grid");
    const state = filters[bank];
    const dialog = byId("jump-dialog");
    byId("jump-scope-legend").hidden = !current.some(question => scopeLabels[question.scope]);
    const nodes = current.map((question, index) => {
      const status = progress.attempts[question.id]?.status || "unseen";
      const node = button(String(index + 1), status, () => {
        dialog.close();
        goTo(index);
      });
      const scope = scopeLabels[question.scope];
      node.setAttribute("aria-label", `第 ${index + 1} 题，${statusLabels[status]}${scope ? `，${scope}` : ""}`);
      if (scope) {
        node.classList.add("scope-marked");
        node.title = scope;
      }
      if (index === state.index) node.setAttribute("aria-current", "true");
      return node;
    });
    grid.replaceChildren(...nodes);
    dialog.showModal();
    nodes[state.index]?.focus();
  }

  function openProgress() {
    const cards = Object.values(banks).map(data => {
      const eligible = data.questions.filter(question => question.answer != null);
      const attempts = eligible.filter(question => progress.attempts[question.id]);
      const correct = attempts.filter(question => progress.attempts[question.id].status === "correct").length;
      const saved = data.questions.filter(question => progress.bookmarks.has(question.id)).length;
      const panel = element("section", "progress-item");
      const bar = element("progress");
      bar.value = attempts.length;
      bar.max = Math.max(eligible.length, 1);
      bar.setAttribute("aria-label", `${data.name}作答进度`);
      const accuracy = attempts.length ? ` · 正确率 ${Math.round(correct / attempts.length * 100)}%` : "";
      panel.append(element("h3", "", data.name), element("p", "", `已作答 ${attempts.length} / ${eligible.length} · 错题 ${attempts.length - correct} · 收藏 ${saved}${accuracy}`), bar);
      return panel;
    });
    byId("progress-content").replaceChildren(...cards);
    byId("progress-dialog").showModal();
  }

  function bankFromHash() {
    if (location.hash === "#practice") return "practice";
    if (location.hash === "#exam" || location.hash === "") return "exam";
    return bank;
  }

  for (const link of document.querySelectorAll("[data-bank]")) {
    link.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const next = link.dataset.bank;
      if (location.hash !== `#${next}`) history.pushState({}, "", `#${next}`);
      if (bank !== next) chooseBank(next);
    });
  }
  window.addEventListener("popstate", () => chooseBank(bankFromHash()));
  window.addEventListener("hashchange", () => chooseBank(bankFromHash()));
  byId("start-practice").addEventListener("click", event => {
    event.preventDefault();
    byId("workbench").scrollIntoView({ block: "start" });
    byId("workbench").focus({ preventScroll: true });
  });
  byId("search").addEventListener("input", event => updateFilter("query", event.target.value));
  byId("source").addEventListener("change", event => updateFilter("source", event.target.value));
  byId("scope").addEventListener("change", event => updateFilter("scope", event.target.value));
  byId("views").addEventListener("click", event => {
    if (event.target.dataset.view) updateFilter("view", event.target.dataset.view);
  });
  byId("filter-toggle").addEventListener("click", event => {
    const toggle = event.currentTarget;
    const opened = toggle.closest(".filters").classList.toggle("is-open");
    toggle.setAttribute("aria-expanded", String(opened));
    toggle.firstChild.nodeValue = opened ? "收起筛选 " : "展开筛选 ";
  });
  byId("open-progress").addEventListener("click", openProgress);
  for (const dialog of document.querySelectorAll("dialog")) {
    dialog.addEventListener("click", event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    });
  }

  chooseBank(bankFromHash());

  function drawHero() {
    const canvas = byId("hero-art");
    const { width, height } = canvas.getBoundingClientRect();
    const scale = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.scale(scale, scale);

    const phone = width < 650;
    const panelWidth = Math.min(620, phone ? width * .74 : width * .61);
    const origin = width - panelWidth * (phone ? .78 : 1);
    const spacing = phone ? 20 : 26;
    const dotGradient = context.createLinearGradient(origin, 0, width, 0);
    dotGradient.addColorStop(0, "#a6baff00");
    dotGradient.addColorStop(.52, "#c0d1ff50");
    dotGradient.addColorStop(1, "#a6baff37");
    context.fillStyle = dotGradient;
    for (let x = origin; x < width; x += spacing) {
      for (let y = 14; y < height; y += spacing) context.fillRect(x, y, 1.5, 1.5);
    }

    context.translate(origin + panelWidth * (phone ? .13 : .06), height * .09);
    const factor = Math.min(panelWidth / 480, height / 310);
    context.scale(factor, factor);
    context.globalAlpha = phone ? .44 : 1;
    const nodes = [[74, 63], [239, 51], [384, 82], [132, 204], [301, 198], [446, 214]];
    const connections = [[0, 1], [0, 3], [1, 2], [1, 3], [1, 4], [2, 4], [2, 5], [3, 4], [4, 5]];
    context.lineWidth = 1.2;
    connections.forEach(([start, end], index) => {
      context.setLineDash(index === 4 || index === 7 ? [] : [4, 6]);
      context.strokeStyle = index === 4 ? "#c5d3ffbe" : "#a2b5ff78";
      context.beginPath();
      context.moveTo(...nodes[start]);
      context.lineTo(...nodes[end]);
      context.stroke();
    });
    context.setLineDash([]);

    nodes.forEach(([x, y], index) => {
      const active = index === 1 || index === 4;
      const radius = active ? 25 : 15;
      context.beginPath();
      context.arc(x, y, radius + 10, 0, Math.PI * 2);
      context.strokeStyle = "#b2c1ff43";
      context.stroke();
      context.beginPath();
      context.arc(x, y, radius, 0, Math.PI * 2);
      context.fillStyle = active ? "#5d75de" : "#293e9c";
      context.fill();
      context.strokeStyle = active ? "#c9d5ff" : "#a3b8fcb0";
      context.stroke();
      context.fillStyle = active ? "#edf0ff" : "#b7c8ff";
      const lines = active ? 3 : 2;
      for (let row = 0; row < lines; row++) context.fillRect(x - (active ? 9 : 5), y - (active ? 7 : 4) + 6 * row, active ? 18 : 10, 2);
    });

    for (const [x, y] of [[267, 118], [188, 200], [409, 135]]) {
      context.save();
      context.translate(x, y);
      context.rotate(Math.PI / 4);
      context.fillStyle = "#ffcf8f";
      context.shadowColor = "#ffd5a6";
      context.shadowBlur = 10;
      context.fillRect(-3.5, -3.5, 7, 7);
      context.restore();
    }
  }

  if ("ResizeObserver" in window) new ResizeObserver(drawHero).observe(byId("hero-art"));
  else { drawHero(); window.addEventListener("resize", drawHero); }
})();
