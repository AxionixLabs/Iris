const $ = selector => document.querySelector(selector);
const pageId = document.body.dataset.page;
const paletteNames = { sage: '鼠尾草绿', sky: '天空蓝', rose: '玫瑰粉', lavender: '雾紫', christmas: '圣诞红' };
const input = $('#searchInput');
const menu = $('#menuButton');
const sidebar = $('#sidebar');
const themeButton = $('#themeButton');
function setMenu(open) {
  sidebar.classList.toggle('open', open);
  menu.setAttribute('aria-expanded', String(open));
  menu.setAttribute('aria-label', open ? '关闭导航' : '打开导航');
}
menu.addEventListener('click', () => setMenu(!sidebar.classList.contains('open')));
document.addEventListener('click', event => {
  if (!event.composedPath().includes(sidebar) && !event.composedPath().includes(menu)) setMenu(false);
});
document.querySelectorAll('#nav a').forEach(link => {
  const active = link.dataset.page === pageId;
  link.classList.toggle('active', active);
  if (active) link.setAttribute('aria-current', 'page');
});
function syncTheme() {
  const dark = document.documentElement.dataset.theme === 'dark';
  themeButton.setAttribute('aria-pressed', String(dark));
  themeButton.setAttribute('aria-label', dark ? '切换为浅色主题' : '切换为暗色主题');
  themeButton.querySelector('span').textContent = dark ? '切换浅色' : '切换暗色';
}
themeButton.addEventListener('click', () => {
  document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  try { localStorage.setItem('deskflow-guide-theme', document.documentElement.dataset.theme); } catch {}
  syncTheme();
});
syncTheme();
function changePalette(value) {
  const palette = Object.hasOwn(paletteNames, value) ? value : 'sage';
  document.documentElement.dataset.palette = palette;
  document.querySelectorAll('[data-palette-control]').forEach(control => { control.value = palette; });
  try { localStorage.setItem('deskflow-guide-palette', palette); } catch {}
}
document.querySelectorAll('[data-palette-control]').forEach(control => control.addEventListener('change', () => changePalette(control.value)));
changePalette(document.documentElement.dataset.palette);
function closeSearch() {
  $('#searchPopover').hidden = true;
  input.setAttribute('aria-expanded', 'false');
}
function search() {
  const q = input.value.trim().toLowerCase();
  const matches = (window.deskflowGuideSearch || []).filter(item => q && `${item.title} ${item.text}`.toLowerCase().includes(q));
  $('#searchStatus').textContent = matches.length ? `找到 ${matches.length} 个相关页面` : '没有匹配结果，试试“截图”“连接”或“提单”';
  $('#searchResults').replaceChildren(...matches.map(item => {
    const link = document.createElement('a');
    link.href = `${item.url}?q=${encodeURIComponent(input.value.trim())}`;
    const title = document.createElement('strong'); title.textContent = item.title;
    const snippet = document.createElement('span');
    const start = Math.max(0, item.text.toLowerCase().indexOf(q) - 18);
    snippet.textContent = `${start ? '…' : ''}${item.text.slice(start, start + 90)}…`;
    link.append(title, snippet); return link;
  }));
  $('#searchPopover').hidden = !q;
  input.setAttribute('aria-expanded', String(!!q));
}
input.addEventListener('input', search);
input.addEventListener('focus', () => { if (input.value.trim()) search(); });
input.addEventListener('keydown', event => {
  const first = $('#searchResults a');
  if (!$('#searchPopover').hidden && first && ['Enter', 'ArrowDown'].includes(event.key)) {
    event.preventDefault(); if (event.key === 'Enter') first.click(); else first.focus();
  }
});
$('#clearSearch').addEventListener('click', () => { input.value = ''; closeSearch(); input.focus(); });
document.addEventListener('click', event => { if (!event.composedPath().includes($('.search-wrap'))) closeSearch(); });
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); input.focus(); }
  if (event.key === 'Escape') {
    const fromSearch = !$('#searchPopover').hidden;
    const fromMenu = sidebar.classList.contains('open');
    if (fromSearch) input.focus(); else if (fromMenu) menu.focus();
    closeSearch(); setMenu(false);
  }
});
function navigateGuide(hash) {
  const target = document.getElementById(hash.slice(1));
  if (!target) return;
  closeSearch(); setMenu(false);
  if (location.hash !== hash) history.pushState(null, '', hash);
  revealTarget();
  target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
}
document.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]');
  if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
  if (!document.getElementById(link.hash.slice(1))) return;
  event.preventDefault(); navigateGuide(link.hash);
});
let scheduled = false;
function updateScrollControls() {
  $('#backToTop').hidden = scrollY < 500;
  scheduled = false;
}
addEventListener('scroll', () => { if (!scheduled) { scheduled = true; requestAnimationFrame(updateScrollControls); } }, { passive: true });
addEventListener('resize', updateScrollControls);

if (pageId === 'home') {
// One workflow for all readers; evidence can come from screenshots or device monitoring.
const journey = [
  ['先把提单配置准备好', '在设置中完成禅道连接与提示词模板，所有提单入口共用这套配置。', '⚙', '提单就绪', '禅道 + AI 模板', './submission.html#submission-config', '查看必备配置 ↗', '准备证据'],
  ['把问题现场清楚地留下来', '截图并标注页面问题；需要手机日志与录屏时，先连接设备并开始监听。', '▧', '记录现场', '截图 / 日志 / 录屏', './submission.html#submission', '按证据选择提单入口 ↗', '确认分析'],
  ['把实际与预期说清楚', '补充预期结果、选择模板并检查分析结果，准确后再确认提交。', '✧', '检查结果', '实际结果 / 预期结果', './submission.html#submission-confirm', '查看确认步骤 ↗', '追踪记录'],
  ['在记录中确认提交结果', '查看任务状态。等待确认时继续处理，已创建时打开禅道查看缺陷。', '✓', '闭环追踪', '提单记录', './submission.html#records', '查看记录状态 ↗', '重新出发']
];
let currentStep = 0;
const journeyTabs = [...document.querySelectorAll('[data-step]')];
function showStep(index, focus = false) {
  currentStep = index;
  journeyTabs.forEach((tab, i) => { tab.setAttribute('aria-selected', String(i === index)); tab.tabIndex = i === index ? 0 : -1; });
  const [title, description, symbol, label, badge, href, link, next] = journey[index];
  journeyTabs.forEach((tab, i) => { tab.textContent = `0${i + 1} ${['配置', '证据', '确认', '记录'][i]}`; });
  $('#journeyTitle').textContent = title;
  $('#journeyDescription').textContent = description;
  $('#phoneSymbol').textContent = symbol;
  $('#phoneLabel').textContent = label;
  $('#journeyBadge').textContent = badge;
  $('#journeyLink').href = href;
  $('#journeyLink').textContent = link;
  $('#journeyCount').textContent = `0${index + 1} / 04`;
  $('#journeyPanel').setAttribute('aria-labelledby', `journey-tab-${index}`);
  $('#journeyNext').textContent = `${index === 3 ? '' : '下一站：'}${next} →`;
  if (focus) journeyTabs[index].focus();
}
journeyTabs.forEach((tab, index) => {
  tab.addEventListener('click', () => showStep(index));
  tab.addEventListener('keydown', event => {
    const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    showStep(event.key === 'Home' ? 0 : event.key === 'End' ? 3 : (index + (event.key === 'ArrowRight' ? 1 : 3)) % 4, true);
  });
});
$('#journeyNext').addEventListener('click', () => showStep((currentStep + 1) % 4));
showStep(0);
}

if (pageId === 'device') {
const checks = [...document.querySelectorAll('.checklist input')];
function updateChecklist(save = true) {
  const count = checks.filter(item => item.checked).length;
  $('#checkStatus').textContent = count === 3 ? '准备就绪，开启你的第一次测试吧 ✓' : `完成 ${count} / 3 项准备`;
  $('#resetChecklist').disabled = count === 0;
  $('.check-next').hidden = count !== 3;
  if (save) { try { localStorage.setItem('deskflow-guide-checklist', JSON.stringify(checks.map(check => check.checked))); } catch {} }
}
try {
  const saved = JSON.parse(localStorage.getItem('deskflow-guide-checklist') || '[]');
  if (Array.isArray(saved)) checks.forEach((check, index) => { check.checked = saved[index] === true; });
} catch {}
checks.forEach(check => check.addEventListener('change', () => updateChecklist()));
$('#resetChecklist').addEventListener('click', () => { checks.forEach(check => { check.checked = false; }); updateChecklist(); });
updateChecklist(false);
const steps = [
  ['先确认授权', '用支持数据传输的 USB 线连接，打开 USB 调试，并在手机上允许这台电脑调试。授权完成后，设备才会出现在列表中。'],
  ['再确认画面', '选择目标设备并等待画面加载。能看到实时画面后，再尝试点击与滑动；没有画面时检查 scrcpy 环境。'],
  ['最后确认监听', '检查日志与录屏采集状态。确认监听已经开始，再复现问题，并记下发生时间。随后进入提单页选择当前监听入口。']
];
function showDeviceStep(index) {
  document.querySelectorAll('[data-device-step]').forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  $('#deviceStepContent').replaceChildren();
  const title = document.createElement('h3'); title.textContent = steps[index][0];
  const text = document.createElement('p'); text.textContent = steps[index][1];
  $('#deviceStepContent').append(title, text);
}
document.querySelectorAll('[data-device-step]').forEach((button, i) => button.addEventListener('click', () => showDeviceStep(i)));
showDeviceStep(0);
}

if (pageId === 'submission-flow') {
const scenarioCards = [...document.querySelectorAll('#submission > .cards > article')];
const scenarioTabs = document.createElement('div');
scenarioTabs.className = 'scenario-tabs';
scenarioTabs.setAttribute('role', 'tablist');
scenarioTabs.setAttribute('aria-label', '选择提单场景');
const scenarioNames = ['截图后直接提单', '手机测试中提单', '历史日志补提'];
let activeScenario = 0;
function selectScenario(index) {
  activeScenario = index;
  [...scenarioTabs.children].forEach((tab, i) => { tab.setAttribute('aria-selected', String(i === index)); tab.tabIndex = i === index ? 0 : -1; });
  scenarioCards.forEach((card, i) => { card.hidden = i !== index; });
}
scenarioCards.forEach((card, index) => {
  const tab = document.createElement('button');
  tab.type = 'button'; tab.id = `scenario-tab-${index}`;
  tab.textContent = scenarioNames[index]; tab.setAttribute('role', 'tab');
  card.id = `scenario-panel-${index}`;
  card.setAttribute('role', 'tabpanel'); card.setAttribute('aria-labelledby', tab.id); card.tabIndex = 0;
  tab.setAttribute('aria-controls', card.id);
  tab.addEventListener('click', () => selectScenario(index));
  tab.addEventListener('keydown', event => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (index + (event.key === 'ArrowRight' ? 1 : 2)) % 3;
    selectScenario(next); scenarioTabs.children[next].focus();
  });
  scenarioTabs.append(tab);
});
scenarioCards[0].parentElement.before(scenarioTabs);
selectScenario(0);
}

// Each submission stage has its own address, so links, refresh and Back preserve context.
let showSubmissionStage = null;
if (pageId === 'submission-flow') {
  const stages = [...document.querySelectorAll('#submission-flow > .guide-subsection')];
  const stageLinks = [...document.querySelectorAll('.flow-rail > .flow-step')];
  let current = 0;
  showSubmissionStage = index => {
    current = Math.max(0, Math.min(stages.length - 1, index));
    stages.forEach((stage, i) => { stage.hidden = i !== current; });
    stageLinks.forEach((link, i) => {
      const active = i === current;
      link.closest('.flow-step').classList.toggle('stage-active', active);
      if (active) link.setAttribute('aria-current', 'step'); else link.removeAttribute('aria-current');
    });
    $('#previousStage').disabled = current === 0;
    $('#nextStage').disabled = current === stages.length - 1;
    $('#stageCounter').textContent = `当前步骤 ${current + 1} / ${stages.length} · ${stages[current].querySelector('h2').textContent}`;
    updateScrollControls();
  };
  $('#previousStage').addEventListener('click', () => navigateGuide(`#${stages[current - 1].id}`));
  $('#nextStage').addEventListener('click', () => navigateGuide(`#${stages[current + 1].id}`));
  showSubmissionStage(0);
}
// Settings use disclosure cards: understand an option, then follow the related workflow.
if (pageId === 'settings') {
  document.querySelectorAll('.settings-explorer > article').forEach(article => {
    const details = document.createElement('details'); details.className = 'setting-disclosure';
    if (article.id) details.id = article.id;
    const summary = document.createElement('summary'); summary.textContent = article.querySelector('h3').textContent;
    article.querySelector('h3').remove();
    const body = document.createElement('div'); body.className = 'setting-disclosure-body';
    body.append(...article.childNodes); details.append(summary, body); article.replaceWith(details);
  });
}
if (pageId === 'hotkeys') {
  const rows = [...document.querySelectorAll('#hotkeys > table tr')];
  rows.forEach((row, index) => {
    row.dataset.shortcutGroup = [1, 3].includes(index) ? 'capture' : 'utility';
    const cell = document.createElement('td'); const button = document.createElement('button');
    button.type = 'button'; button.className = 'copy-shortcut'; button.textContent = '复制';
    button.setAttribute('aria-label', `复制${row.querySelector('td').textContent}快捷键`);
    button.addEventListener('click', async () => {
      const text = row.querySelector('th').textContent;
      try {
        await navigator.clipboard.writeText(text);
        $('#shortcutFeedback').textContent = `已复制 ${text}。这是组合键文字，请回到实际应用使用。`;
      } catch {
        $('#shortcutFeedback').textContent = `当前浏览器未允许复制，请手动选中：${text}`;
        const selection = getSelection(); const range = document.createRange();
        range.selectNodeContents(row.querySelector('th')); selection.removeAllRanges(); selection.addRange(range);
      }
    });
    cell.append(button); row.append(cell);
  });
  document.querySelectorAll('[data-shortcut-filter]').forEach(button => button.addEventListener('click', () => {
    const filter = button.dataset.shortcutFilter;
    document.querySelectorAll('[data-shortcut-filter]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    rows.forEach(row => { row.hidden = filter !== 'all' && row.dataset.shortcutGroup !== filter; });
    $('#shortcutFeedback').textContent = `正在查看 ${rows.filter(row => !row.hidden).length} 个快捷键。`;
  }));
}
if (pageId === 'faq') {
  const questions = [...document.querySelectorAll('#faq > details')];
  function filterFaq() {
    const q = $('#faqFilter').value.trim().toLowerCase();
    questions.forEach(question => { question.hidden = !!q && !question.textContent.toLowerCase().includes(q); });
    $('#faqStatus').textContent = questions.some(question => !question.hidden) ? `找到 ${questions.filter(question => !question.hidden).length} 个问题，点击标题查看排查方法。` : '没有找到对应问题。清空关键词，或搜索“截图”“设备”“提单”。';
    $('#expandFaq').disabled = $('#collapseFaq').disabled = questions.every(question => question.hidden);
  }
  $('#faqFilter').addEventListener('input', filterFaq);
  $('#expandFaq').addEventListener('click', () => questions.filter(question => !question.hidden).forEach(question => { question.open = true; }));
  $('#collapseFaq').addEventListener('click', () => questions.forEach(question => { question.open = false; }));
  filterFaq();
}
function revealTarget() {
  const target = document.getElementById(location.hash.slice(1));
  if (!target) return;
  if (showSubmissionStage) {
    const stages = [...document.querySelectorAll('#submission-flow > .guide-subsection')];
    const index = stages.findIndex(stage => stage === target || stage.contains(target));
    if (index >= 0) showSubmissionStage(index);
  }
  const disclosure = target.closest('details');
  if (disclosure) disclosure.open = true;
}
addEventListener('hashchange', revealTarget);
addEventListener('popstate', () => { revealTarget(); updateScrollControls(); });
revealTarget();
const query = new URLSearchParams(location.search).get('q');
if (query) {
  const needle = query.toLowerCase();
  const matchingStage = [...document.querySelectorAll('#submission-flow > .guide-subsection')].find(stage => stage.textContent.toLowerCase().includes(needle));
  if (matchingStage && !location.hash) navigateGuide(`#${matchingStage.id}`);
  const matchingScenario = [...document.querySelectorAll('#submission > .cards > article')].findIndex(card => card.textContent.toLowerCase().includes(needle));
  if (matchingScenario >= 0) $(`#scenario-tab-${matchingScenario}`)?.click();
  document.querySelectorAll('details').forEach(detail => { if (detail.textContent.toLowerCase().includes(needle)) detail.open = true; });
  if ($('#faqFilter')) { $('#faqFilter').value = query; $('#faqFilter').dispatchEvent(new Event('input')); }
}
// Continue supporting links shared before the guide was split into six documents.
if (pageId === 'home' && location.hash) {
  const oldTargets = { device:'connect.html', 'getting-started':'connect.html', 'submission-flow':'submission.html', 'submission-config':'submission.html', 'submission-config-steps':'submission.html', submission:'submission.html', 'submission-shortcuts':'submission.html', 'submission-confirm':'submission.html', records:'submission.html', settings:'settings.html', 'settings-appearance':'settings.html', 'settings-environment':'settings.html', hotkeys:'shortcuts.html', screenshot:'shortcuts.html', clipboard:'shortcuts.html', faq:'faq.html' };
  const destination = oldTargets[location.hash.slice(1)];
  if (destination) location.replace(`./${destination}${location.hash}`);
}
updateScrollControls();
