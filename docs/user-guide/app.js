const $ = selector => document.querySelector(selector);
const input = $('#searchInput');
const sections = [...document.querySelectorAll('main section[data-title]')];
const links = [...document.querySelectorAll('#nav a')];
const menu = $('#menuButton');
const sidebar = $('#sidebar');
const themeButton = $('#themeButton');
const audienceOptions = [...document.querySelectorAll('[data-audience-choice]')];
const audienceLabels = { web: 'Web 端测试', app: 'APP 端测试' };
let activeAudience = 'web';
try { activeAudience = localStorage.getItem('deskflow-guide-audience') === 'app' ? 'app' : 'web'; } catch {}
function updateAudience(type, focus = false) {
  activeAudience = type === 'app' ? 'app' : 'web';
  try { localStorage.setItem('deskflow-guide-audience', activeAudience); } catch {}
  document.documentElement.dataset.audience = activeAudience;
  audienceOptions.forEach(button => {
    const selected = button.dataset.audienceChoice === activeAudience;
    button.setAttribute('aria-selected', String(selected));
    if (focus && selected) button.focus();
  });
  $('#audienceDescription').textContent = activeAudience === 'web'
    ? '推荐路径：全屏截图 → 标注问题 → AI 一键提单。手机工具只在需要验证真机时使用。'
    : '推荐路径：连接手机 → 实时投屏 → 采集日志和录屏 → AI 一键提单。';
  document.querySelectorAll('[data-audience]').forEach(section => {
    const relevant = section.dataset.audience === 'both' || section.dataset.audience === activeAudience;
    section.classList.toggle('audience-secondary', !relevant);
  });
  links.forEach(link => {
    const audience = link.dataset.audience;
    link.classList.toggle('audience-recommended', !audience || audience === activeAudience);
  });
  const primary = activeAudience === 'web' ? '#screenshot' : '#device';
  $('#audienceSwitcher').querySelector('.eyebrow').textContent = `${activeAudience === 'web' ? 'WEB TESTING PATH' : 'APP TESTING PATH'} · 已为你整理`;
  if (focus) document.querySelector(primary)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
audienceOptions.forEach(button => button.addEventListener('click', () => updateAudience(button.dataset.audienceChoice, true)));
audienceOptions.forEach(button => button.addEventListener('keydown', event => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault(); updateAudience(button.dataset.audienceChoice === 'web' ? 'app' : 'web', true);
}));
updateAudience(activeAudience);
// Add a compact audience label to every chapter heading so the scope is visible while reading.
const audienceSectionLabels = { web: 'WEB 端重点', app: 'APP 端重点', both: 'WEB / APP 通用' };
document.querySelectorAll('section[data-audience]').forEach(section => {
  const heading = section.querySelector('.section-heading');
  if (!heading || heading.querySelector('.audience-label')) return;
  const label = document.createElement('span');
  label.className = 'audience-label';
  label.textContent = audienceSectionLabels[section.dataset.audience] || '';
  heading.append(label);
});
function syncTheme() {
  const dark = document.documentElement.dataset.theme === 'dark';
  themeButton.setAttribute('aria-pressed', String(dark));
  themeButton.setAttribute('aria-label', dark ? '切换为浅色主题' : '切换为暗色主题');
  themeButton.querySelector('span').textContent = dark ? '切换浅色' : '切换暗色';
}
themeButton.addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('deskflow-guide-theme', theme); } catch {}
  syncTheme();
});
syncTheme();
function setMenu(open) {
  sidebar.classList.toggle('open', open);
  menu.setAttribute('aria-expanded', String(open));
  menu.setAttribute('aria-label', open ? '关闭导航' : '打开导航');
}
menu.addEventListener('click', () => setMenu(!sidebar.classList.contains('open')));
links.forEach(link => link.addEventListener('click', () => setMenu(false)));
document.addEventListener('click', event => { if (!sidebar.contains(event.target) && !menu.contains(event.target)) setMenu(false); });
// Capture all reference text before scenario panels are collapsed.
const searchIndex = sections.map(section => ({ section, title: section.querySelector('h1,h2').textContent, text: section.innerText.replace(/\s+/g, ' ').trim() }));
function closeSearch() {
  $('#searchPopover').hidden = true;
  input.setAttribute('aria-expanded', 'false');
}
function search() {
  const query = input.value.trim().toLowerCase();
  const matches = query ? searchIndex.filter(item => `${item.section.dataset.title} ${item.text}`.toLowerCase().includes(query)) : [];
  const status = $('#searchStatus');
  status.textContent = matches.length ? `找到 ${matches.length} 个章节 · 点击跳转` : '没有匹配结果，试试下面的关键词';
  $('#searchResults').replaceChildren(...matches.map(item => {
    const link = document.createElement('a');
    link.href = `#${item.section.id}`;
    const title = document.createElement('strong'); title.textContent = item.title;
    const snippet = document.createElement('span');
    const start = Math.max(0, item.text.toLowerCase().indexOf(query) - 16);
    snippet.textContent = `${start ? '…' : ''}${item.text.slice(start, start + 85)}…`;
    link.append(title, snippet);
    link.addEventListener('click', () => {
      // Reveal the matching scenario or FAQ before navigating to its chapter.
      if (item.section.id === 'submission') {
        const index = scenarioCards.findIndex(card => card.textContent.toLowerCase().includes(query));
        if (index >= 0) selectScenario(index);
      }
      item.section.querySelectorAll('details').forEach(detail => { if (detail.textContent.toLowerCase().includes(query)) detail.open = true; });
    });
    return link;
  }));
  if (query && !matches.length) {
    ['设备', '截图', '快捷键'].forEach(term => {
      const button = document.createElement('button'); button.type = 'button'; button.textContent = `搜索“${term}”`;
      button.addEventListener('click', () => { input.value = term; search(); input.focus(); });
      $('#searchResults').append(button);
    });
  }
  $('#searchPopover').hidden = !query;
  input.setAttribute('aria-expanded', String(!!query));
}
input.addEventListener('input', search);
input.addEventListener('focus', () => { if (input.value.trim()) search(); });
input.addEventListener('keydown', event => {
  if (event.key === 'ArrowDown' || event.key === 'Enter') {
    const first = $('#searchResults').querySelector('a,button');
    if (!$('#searchPopover').hidden && first) {
      event.preventDefault();
      if (event.key === 'Enter') first.click(); else first.focus();
    }
  }
});
$('#clearSearch').addEventListener('click', () => { input.value = ''; closeSearch(); input.focus(); });
document.addEventListener('click', event => { if (!event.composedPath().includes($('.search-wrap'))) closeSearch(); });
document.addEventListener('keydown', event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); input.focus(); }
  if (event.key === 'Escape') {
    const wasSearch = !$('#searchPopover').hidden;
    const wasMenu = sidebar.classList.contains('open');
    if (wasSearch) input.focus(); else if (wasMenu) menu.focus();
    closeSearch(); setMenu(false);
  }
});
const journey = [
  ['先和你的设备打个招呼', '打开 USB 调试，连接手机并允许授权。一切从一个稳定的连接开始。', '↔', '准备连接', 'USB / ADB', '#device', '查看连接说明 ↗', '复现问题'],
  ['让问题，再发生一次', '在实时投屏中操作手机，观察异常表现。让每一个问题都有清晰的复现路径。', '◎', '实时观察', '触摸 · 滑动 · 输入', '#device', '了解投屏操作 ↗', '采集证据'],
  ['把关键现场，留在手边', '设备监听会自动采集日志与录屏。也可以通过全屏截图，标记你发现的问题。', '▧', '保留现场', '日志 + 录屏 + 截图', '#screenshot', '学习截图标注 ↗', '提交缺陷'],
  ['从一份证据，到一个缺陷', '补充预期结果与说明，交给 AI 整理。检查分析结果，再提交到禅道并追踪处理。', '✓', '发现有回响', 'AI → 禅道', '#submission', '选择我的提单场景 ↗', '重新出发']
];
let currentStep = 0;
const journeyTabs = [...document.querySelectorAll('[data-step]')];
function showStep(index, focus = false) {
  currentStep = index;
  journeyTabs.forEach((tab, i) => { tab.setAttribute('aria-selected', String(i === index)); tab.tabIndex = i === index ? 0 : -1; });
  const [title, description, symbol, label, badge, href, link, next] = journey[index];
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
// Keep the chapter sequence consistent as the guide grows.
sections.slice(1).forEach((section, index) => { section.querySelector('.number').textContent = String(index + 1).padStart(2, '0'); });
let scheduled = false;
function updateProgress() {
  const visible = sections.filter(section => !section.classList.contains('hidden'));
  const current = visible.filter(section => section.getBoundingClientRect().top <= 180).at(-1) || visible[0];
  links.forEach(link => { const active = link.hash === `#${current?.id}`; link.classList.toggle('active', active); if (active) link.setAttribute('aria-current', 'location'); else link.removeAttribute('aria-current'); });
  const range = document.documentElement.scrollHeight - innerHeight;
  const percent = range > 0 ? Math.round(scrollY / range * 100) : 100;
  $('#readingProgress').style.width = `${Math.max(0, Math.min(100, percent))}%`;
  $('#readingLabel').textContent = current ? `${current.querySelector('h1,h2').textContent} · ${percent}%` : '试试其他关键词';
  $('#backToTop').hidden = scrollY < 500;
  scheduled = false;
}
addEventListener('scroll', () => { if (!scheduled) { scheduled = true; requestAnimationFrame(updateProgress); } }, { passive: true });
addEventListener('resize', updateProgress);
updateProgress();

// The simulator is a documentation view: menu actions only change this panel.
const simulatorFeatures = {
  device: { group: 'device', title: '手机工具', eyebrow: 'CONNECT & OBSERVE', tag: '从这里开始', symbol: '▣', preview: '你的测试工作台', caption: '连接 → 投屏 → 采集', intro: '集中查看 Android 设备，在实时画面中复现问题，同时保留日志与录屏。', steps: ['打开手机的开发者选项与 USB 调试，连接电脑并允许调试授权。', '在设备列表中选择目标手机，等待实时画面加载。', '观察设备信息和监听状态，确认采集已开始。'], note: '设备未出现时，先检查数据线与调试授权，再使用环境检测排查 ADB。', href: '#device' },
  screen: { group: 'device', title: '实时投屏', eyebrow: 'SEE & INTERACT', tag: '观察问题现场', symbol: '◎', preview: '手机画面，就在眼前', caption: '触摸 · 滑动 · 键盘输入', intro: '在桌面上查看并操作手机，用一条连贯的操作路径复现异常。', steps: ['先在手机工具中选中已授权的设备。', '等待画面加载后，直接在设备画面中点击、滑动或输入。', '复现问题时记住发生时间，便于提单时定位证据。'], note: '没有实时画面时，检查 scrcpy 环境，并重启应用后重新选择设备。', href: '#device' },
  logs: { group: 'device', title: '日志记录', eyebrow: 'KEEP THE EVIDENCE', tag: '找回历史现场', symbol: '≡', preview: '每次监听，都有记录', caption: '日志 · 录屏 · 历史草稿', intro: '从手机工具进入日志记录，查看历史采集内容，或对过去发现的问题补提缺陷。', steps: ['在手机工具中点击“日志记录”。', '找到对应的历史记录，核对时间与设备。', '点击该行的“AI 一键提单”，调整问题时间节点并补充说明。'], note: '“进行中”的记录不能从历史行提单。当前监听请使用手机工具页面的 AI 一键提单入口。', href: '#submission', scenario: 2 },
  submission: { group: 'device', title: 'AI 一键提单', eyebrow: 'FROM EVIDENCE TO ISSUE', tag: '整理成可追踪的缺陷', symbol: '✧', preview: '让证据说清楚问题', caption: '证据 → AI 分析 → 禅道', intro: '把实际结果、预期结果和测试证据交给 AI 整理，再确认并提交到禅道。', steps: ['设备监听开始后复现问题，点击“AI 一键提单”或按 Ctrl + Shift + B。', '确认发现 Bug，选择发生时间并检查日志、录屏和图片。', '补充说明后启动分析，检查结果并按提单回显配置完成提交。'], note: '首次使用前请在“设置 → 提单配置”中完成禅道连接与提示词模板配置。截图也可独立发起提单。', href: '#submission', scenario: 1 },
  mesh: { group: 'mesh', title: 'DeviceMesh', eyebrow: 'EXPLORE THE WORKSPACE', tag: '当前版本预留', symbol: '⌘', preview: 'DeviceMesh', caption: '主导航中的预留页面', intro: 'DeviceMesh 已在应用主导航中提供入口。当前代码中的页面仍为空白，暂时没有可操作的功能。', steps: ['在应用左侧点击“DeviceMesh”进入该页面。', '当前版本的设备连接、投屏和采集仍从“手机工具”进入。'], note: '此导览如实展示当前实现。需要开始测试时，请点击模拟器左侧的“手机工具”。' },
  settings: { group: 'settings', title: '设置', eyebrow: 'MAKE IT YOURS', tag: '按习惯调整工作台', symbol: '⚙', preview: '把工具调成顺手的样子', caption: '外观 · 快捷键 · 提单 · 系统', intro: '设置分为四个分类。点击上方分类菜单，了解每类配置的用途与操作入口。', steps: ['在应用左侧主导航点击“设置”。', '选择外观与字体、快捷与截图、提单配置或系统设置。', '根据对应配置项完成调整，并留意应用的保存反馈。'], note: '部分高级选项仅在调试模式中显示，请以当前应用实际可见项为准。', href: '#settings' },
  appearance: { group: 'settings', title: '外观与字体', eyebrow: 'A COMFORTABLE WORKSPACE', tag: '舒适阅读与操作', symbol: '◐', preview: '你的主题，你的节奏', caption: '浅色 / 暗色 · 主题色', intro: '调整应用主题、强调色和字体，让长时间测试时的界面更适合你的使用习惯。', steps: ['进入“设置 → 外观与字体”。', '选择暗色或亮色，再选择需要的主题色。', '按可见选项调整字体；主题切换会立即应用。'], note: '本手册右上角的主题切换只改变手册外观，不会修改 DeskFlow 应用设置。', href: '#settings' },
  hotkeys: { group: 'settings', title: '快捷与截图', eyebrow: 'LESS FRICTION', tag: '常用操作，一步抵达', symbol: '⌨', preview: '把高频动作变成快捷键', caption: '唤起 · 提单 · 截图 · 剪贴板', intro: '集中配置显示主窗口、AI 一键提单、全屏截图和剪贴板历史的快捷键。', steps: ['进入“设置 → 快捷与截图”。', '点击需要修改的快捷键输入区，按下新的组合键。', '确认或取消修改；截图保存目录也在此分类中配置。'], note: '默认截图为 Ctrl + `，剪贴板历史为 Ctrl + Shift + V。若已自定义，请使用自己保存的组合键。', href: '#settings' },
  zentao: { group: 'settings', title: '提单配置', eyebrow: 'READY TO SUBMIT', tag: '先配置，再提单', symbol: '↗', preview: '连接你的缺陷工作流', caption: '禅道连接 · 提示词 · 提单回显', intro: '维护禅道连接信息与 AI 提示词模板，决定分析结果如何进入缺陷提交流程。', steps: ['进入“设置 → 提单配置”，填写禅道连接与账号信息。', '验证连接并保存配置。', '维护提示词模板，按需开启提单回显以在提交前检查分析结果。'], note: '此模拟器不收集账号或密码。请在真实应用的设置页面完成连接配置。', href: '#submission' },
  system: { group: 'settings', title: '系统设置', eyebrow: 'KEEP THINGS RUNNING', tag: '启动与维护', symbol: '⚙', preview: '让工作台保持就绪', caption: '开机启动 · 环境检测 · 设备缓存', intro: '调整开机启动行为，检测运行环境，并维护本地设备采集缓存。', steps: ['进入“设置 → 系统设置”。', '按需要设置开机启动，或点击“检测环境”检查依赖。', '需要释放存储时先确认日志和录屏已留存，再使用设备缓存清理。'], note: '清空设备缓存会影响本地日志、录屏及监听数据。此导览仅介绍，不执行任何清理。', href: '#settings' },
  environment: { group: 'settings', title: '环境检测', eyebrow: 'CHECK BEFORE YOU START', tag: '连接异常时先排查', symbol: '✓', preview: '确认工具依赖已就绪', caption: 'ADB · scrcpy · FFmpeg', intro: '检查设备连接、投屏和录屏所依赖的工具，为定位环境问题提供线索。', steps: ['进入“设置 → 系统设置”。', '点击“检测环境”。', '按检测结果补齐 ADB、scrcpy、FFmpeg 等依赖，再重新连接设备。'], note: '手机仍需打开 USB 调试并允许电脑授权。环境检测通过不代表手机已完成授权。', href: '#faq' },
  records: { group: 'records', title: '提单记录', eyebrow: 'FOLLOW THE OUTCOME', tag: '从发现到解决', symbol: '≡', preview: '每一个缺陷，都有后续', caption: '等待确认 · 已创建 · 分析失败', intro: '集中查看缺陷任务的分析和提交状态，并继续处理需要确认或重试的记录。', steps: ['禅道账号在线时，点击应用标题栏的“提单记录”。', '打开记录详情，检查分析结果、关联设备与附件路径。', '按状态确认提单、重新分析，或通过“打开禅道”查看已创建的缺陷。'], note: '已过期的分析结果需要重新发起提单。标题栏入口会随账号连接状态显示。', href: '#records' },
  screenshot: { group: 'utilities', title: '全屏截图', eyebrow: 'CAPTURE THE MOMENT', tag: '随时记录问题', symbol: '▧', preview: '让问题，一目了然', caption: '框选 · 标注 · 保存 / 提单', intro: '截取桌面任意区域，用箭头、矩形与文字标记问题，也可以从截图直接发起提单。', steps: ['默认按 Ctrl + ` 进入全屏截图模式。', '拖动框选区域，添加箭头、矩形或文字标注。', '保存、复制图片，或点击“一键提单”带入当前截图。'], note: '截图提单不需要连接手机，也不会自动附带手机日志或录屏。', href: '#screenshot' },
  clipboard: { group: 'utilities', title: '剪贴板历史', eyebrow: 'FIND IT AGAIN', tag: '找回刚刚复制的内容', symbol: '▤', preview: '文本与图片，随时找回', caption: '搜索 · 预览 · 重新复制', intro: '查看最近复制的文本和图片，在独立剪贴板窗口里快速搜索并重新使用。', steps: ['默认按 Ctrl + Shift + V 打开剪贴板历史窗口。', '搜索关键词，或浏览最近的文本与图片。', '预览需要的内容并复制，再返回目标应用使用。'], note: '默认最多保留 100 条历史。可用配置项会因应用模式而有所不同。', href: '#clipboard' }
};
const simulatorMenus = {
  device: ['device', 'screen', 'logs', 'submission'],
  mesh: ['mesh'],
  settings: ['appearance', 'hotkeys', 'zentao', 'system', 'environment'],
  records: ['records'],
  utilities: ['screenshot', 'clipboard']
};
const simulatorGroupNames = { device: '手机工具', mesh: 'DeviceMesh', settings: '设置', records: '标题栏', utilities: '快捷工具' };
let simulatorSelection = 'device';
const simulatorHistory = ['device'];
let simulatorHistoryIndex = 0;
function showSimulatorFeature(key, announce = true, record = true) {
  const feature = simulatorFeatures[key];
  if (!feature) return;
  if (record && key !== simulatorHistory[simulatorHistoryIndex]) {
    simulatorHistory.splice(simulatorHistoryIndex + 1);
    simulatorHistory.push(key);
    simulatorHistoryIndex = simulatorHistory.length - 1;
  }
  simulatorSelection = key;
  $('#simBreadcrumb').textContent = `${simulatorGroupNames[feature.group]} / ${feature.title === '手机工具' ? '设备总览' : feature.title}`;
  $('#simEyebrow').textContent = feature.eyebrow;
  $('#simTag').textContent = feature.tag;
  $('#simTitle').textContent = feature.title;
  $('#simIntro').textContent = feature.intro;
  $('#simSymbol').textContent = feature.symbol;
  $('#simPreviewTitle').textContent = feature.preview;
  $('#simPreviewCaption').textContent = feature.caption;
  $('#simSteps').replaceChildren(...feature.steps.map(text => { const li = document.createElement('li'); li.textContent = text; return li; }));
  $('#simNote').textContent = feature.note;
  const detail = $('#simDetailLink');
  detail.hidden = !feature.href;
  if (feature.href) detail.setAttribute('href', feature.href);
  const context = $('#simContextMenu');
  context.setAttribute('aria-label', `${simulatorGroupNames[feature.group]}功能`);
  context.replaceChildren(...simulatorMenus[feature.group].map(id => {
    const button = document.createElement('button');
    button.type = 'button'; button.dataset.sim = id; button.textContent = simulatorFeatures[id].title;
    return button;
  }));
  // Shortcut tools are always reachable without inventing primary application menus.
  for (const id of simulatorMenus.utilities) {
    if (feature.group === 'utilities') break;
    const button = document.createElement('button');
    button.type = 'button'; button.dataset.sim = id; button.textContent = `${simulatorFeatures[id].title} ↗`;
    context.append(button);
  }
  document.querySelectorAll('[data-sim]').forEach(button => {
    const active = button.dataset.sim === key || (button.closest('.sim-sidebar') && button.dataset.sim === feature.group);
    if (active) button.setAttribute('aria-current', 'true'); else button.removeAttribute('aria-current');
  });
  if (announce) $('#simAnnouncement').textContent = `已打开「${feature.title}」功能介绍`;
  $('#simBack').disabled = simulatorHistoryIndex === 0;
  $('#simForward').disabled = simulatorHistoryIndex === simulatorHistory.length - 1;
  $('#simReset').disabled = key === 'device';
}
$('.tool-simulator').addEventListener('click', event => {
  const button = event.target.closest('button[data-sim]');
  if (!button) return;
  const wasContext = !!button.closest('#simContextMenu');
  showSimulatorFeature(button.dataset.sim);
  // Context buttons are rebuilt on navigation. Restore focus to their replacement.
  if (wasContext) $('#simContextMenu').querySelector(`[data-sim="${simulatorSelection}"]`)?.focus();
});
$('#simDetailLink').addEventListener('click', () => {
  const feature = simulatorFeatures[simulatorSelection];
  if (feature.scenario !== undefined) selectScenario(feature.scenario);
  $('#returnToSimulator').hidden = false;
  $('#returnToSimulator').textContent = `← 返回导览 · ${feature.title}`;
});
showSimulatorFeature('device', false);
$('#simBack').addEventListener('click', () => {
  if (simulatorHistoryIndex > 0) showSimulatorFeature(simulatorHistory[--simulatorHistoryIndex], true, false);
});
$('#simForward').addEventListener('click', () => {
  if (simulatorHistoryIndex < simulatorHistory.length - 1) showSimulatorFeature(simulatorHistory[++simulatorHistoryIndex], true, false);
});
$('#simReset').addEventListener('click', () => showSimulatorFeature('device'));
function navigateGuide(hash) {
  const target = document.getElementById(hash.slice(1));
  if (!target) return;
  closeSearch(); setMenu(false);
  if (location.hash !== hash) history.pushState(null, '', hash);
  target.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
  if (hash === '#simulator' || hash === '#simFeature') $('#returnToSimulator').hidden = true;
}
document.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]');
  if (!link || event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
  if (!document.getElementById(link.hash.slice(1))) return;
  event.preventDefault(); navigateGuide(link.hash);
});
document.querySelectorAll('[data-guide-feature]').forEach(button => button.addEventListener('click', () => {
  showSimulatorFeature(button.dataset.guideFeature);
  navigateGuide('#simFeature');
}));
$('#returnToSimulator').addEventListener('click', () => {
  navigateGuide('#simulator');
  $('#simDetailLink').focus({ preventScroll: true });
});
