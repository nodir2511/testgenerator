"use strict";
(function() {
  // Отчёт в журнал ошибок сайта (client_errors через RPC report_client_error; анониму разрешено, частота ограничена в базе)
  var sent = {};
  window.gameReport = function(msg, stack) {
    try {
      var cfg = window.GAME_CFG || {};
      if (!cfg.url || !cfg.key || sent[msg]) return;
      sent[msg] = 1;
      var x = new XMLHttpRequest();
      x.open("POST", cfg.url + "/rest/v1/rpc/report_client_error");
      x.setRequestHeader("Content-Type", "application/json");
      x.setRequestHeader("apikey", cfg.key);
      x.setRequestHeader("Authorization", "Bearer " + cfg.key);
      x.send(JSON.stringify({ p_message: "[игра priem] " + String(msg).slice(0, 900), p_stack: String(stack || "").slice(0, 3800) + "\nUA: " + navigator.userAgent, p_url: location.href, p_version: "game" }));
    } catch (e) {
    }
  };
  window.addEventListener("unhandledrejection", function(e) {
    var r = e && e.reason;
    window.gameReport("unhandledrejection: " + (r && r.message || r), r && r.stack);
  });
  window.onerror = function(m, u, l, c, err) {
    window.gameReport(m + " (стр. " + l + ":" + c + ")", err && err.stack);
    var b = document.getElementById("errbox");
    if (!b) {
      b = document.createElement("div");
      b.id = "errbox";
      b.style.cssText = "position:fixed;left:8px;right:8px;bottom:8px;z-index:999;background:#7a1f1f;color:#fff;padding:10px;font:13px sans-serif;border-radius:8px";
      document.body.appendChild(b);
    }
    b.textContent = "Ошибка: " + m + " (стр. " + l + "). Сообщите разработчику.";
  };
  var O = Object, A = Array.prototype, S = String.prototype;
  if (!O.entries) O.entries = function(o) {
    return O.keys(o).map(function(k) {
      return [k, o[k]];
    });
  };
  if (!O.values) O.values = function(o) {
    return O.keys(o).map(function(k) {
      return o[k];
    });
  };
  if (!O.fromEntries) O.fromEntries = function(a) {
    var r = {};
    for (var i = 0; i < a.length; i++) r[a[i][0]] = a[i][1];
    return r;
  };
  if (!O.assign) O.assign = function(t) {
    for (var i = 1; i < arguments.length; i++) {
      var s = arguments[i];
      if (s) {
        for (var k in s) if (O.prototype.hasOwnProperty.call(s, k)) t[k] = s[k];
      }
    }
    return t;
  };
  if (!A.includes) A.includes = function(x) {
    return this.indexOf(x) > -1;
  };
  if (!S.includes) S.includes = function(x, p) {
    return this.indexOf(x, p || 0) > -1;
  };
  if (!S.startsWith) S.startsWith = function(x, p) {
    p = p || 0;
    return this.substr(p, x.length) === x;
  };
  if (!S.endsWith) S.endsWith = function(x) {
    return this.slice(-x.length) === x;
  };
  if (!S.padStart) S.padStart = function(n, c) {
    var t = String(this);
    c = c || " ";
    while (t.length < n) t = c + t;
    return t;
  };
  if (!S.padEnd) S.padEnd = function(n, c) {
    var t = String(this);
    c = c || " ";
    while (t.length < n) t += c;
    return t;
  };
  if (!A.find) A.find = function(f) {
    for (var i = 0; i < this.length; i++) if (f(this[i], i, this)) return this[i];
  };
  if (!A.findIndex) A.findIndex = function(f) {
    for (var i = 0; i < this.length; i++) if (f(this[i], i, this)) return i;
    return -1;
  };
  if (!A.fill) A.fill = function(v) {
    for (var i = 0; i < this.length; i++) this[i] = v;
    return this;
  };
  if (!window.Element.prototype.closest) window.Element.prototype.closest = function(s) {
    var e = this;
    while (e && e.nodeType === 1) {
      if ((e.matches || e.msMatchesSelector).call(e, s)) return e;
      e = e.parentElement;
    }
    return null;
  };
})();
var __defProp = Object.defineProperty;
var __defProps = Object.defineProperties;
var __getOwnPropDescs = Object.getOwnPropertyDescriptors;
var __getOwnPropSymbols = Object.getOwnPropertySymbols;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __propIsEnum = Object.prototype.propertyIsEnumerable;
var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
var __spreadValues = (a, b) => {
  for (var prop in b || (b = {}))
    if (__hasOwnProp.call(b, prop))
      __defNormalProp(a, prop, b[prop]);
  if (__getOwnPropSymbols)
    for (var prop of __getOwnPropSymbols(b)) {
      if (__propIsEnum.call(b, prop))
        __defNormalProp(a, prop, b[prop]);
    }
  return a;
};
var __spreadProps = (a, b) => __defProps(a, __getOwnPropDescs(b));
var __objRest = (source, exclude) => {
  var target = {};
  for (var prop in source)
    if (__hasOwnProp.call(source, prop) && exclude.indexOf(prop) < 0)
      target[prop] = source[prop];
  if (source != null && __getOwnPropSymbols)
    for (var prop of __getOwnPropSymbols(source)) {
      if (exclude.indexOf(prop) < 0 && __propIsEnum.call(source, prop))
        target[prop] = source[prop];
    }
  return target;
};
var __async = (__this, __arguments, generator) => {
  return new Promise((resolve, reject) => {
    var fulfilled = (value) => {
      try {
        step(generator.next(value));
      } catch (e) {
        reject(e);
      }
    };
    var rejected = (value) => {
      try {
        step(generator.throw(value));
      } catch (e) {
        reject(e);
      }
    };
    var step = (x) => x.done ? resolve(x.value) : Promise.resolve(x.value).then(fulfilled, rejected);
    step((generator = generator.apply(__this, __arguments)).next());
  });
};
// Случаи и правила подсчёта — в engine.js (games-src/priem-patsienta/engine.js, подключается до app.js как PRIEM)
const E = PRIEM;
const { PTS, EVP, fmt, TESTS, TMIN, BASE, ansOf, cxNew, shown, cxBase, cxMax, spent, vitals, fill, fuList } = E;
const $ = (id) => document.getElementById(id);
const CC = ["#F59E0B", "#3B82F6", "#14B8A6", "#8B5CF6", "#EC4899"];
const ZONES = {
  skin: ["Кожа, слизистые", 150, 84, 18, 128, 58, "end"],
  tongue: ["Язык", 200, 126, 16, 252, 132, "start"],
  pulse: ["Пульс, АД", 66, 466, 24, 66, 506, "middle"],
  lungs: ["Лёгкие", 162, 246, 24, 162, 284, "middle"],
  heart: ["Сердце", 238, 256, 22, 238, 292, "middle"],
  epi: ["Эпигастрий", 200, 336, 26, 234, 328, "start"],
  rhyp: ["Правое подреберье", 132, 358, 20, 132, 392, "middle"],
  eyes: ["Глаза, взгляд", 200, 90, 26, 246, 72, "start"],
  neck: ["Щитовидная железа", 200, 166, 15, 230, 160, "start"],
  tremor: ["Руки, тремор", 334, 456, 22, 334, 498, "middle"],
  legs: ["Голени, отёки", 170, 572, 20, 138, 568, "end"],
  pyloro: ["Пилородуоденальная зона", 184, 404, 17, 208, 410, "start"],
  rlq: ["Правая подвздошная", 150, 470, 22, 150, 446, "middle"],
  reflex: ["Рефлексы", 232, 572, 18, 262, 568, "start"],
  chest: ["Грудные железы", 200, 214, 15, 222, 210, "start"],
  habitus: ["Пропорции тела", 303, 320, 20, 303, 358, "middle"],
  genit: ["Половые органы", 200, 512, 18, 224, 518, "start"]
};
const PH = [["💬", "Расспрос"], ["🩺", "Осмотр"], ["🧪", "Обследование"], ["📋", "Диагноз"], ["💊", "Лечение"]];
const isPain = (t) => /болезнен|напряж/i.test(t) && !/безболезн/i.test(t);
const lastVar = BASE.map(() => -1);
function build(bi) {
  const C = E.buildCase(bi, { avoid: lastVar[bi] });
  lastVar[bi] = C.vi;
  return C;
}
const SEC = [["ter", "🫀", "Терапия", "Внутренние болезни"], ["endo", "🦋", "Эндокринология", "Щитовидная железа и другие эндокринные темы"], ["ped", "🧒", "Педиатрия", "Дети и подростки"]];
const TOPICS = [["ulcer", "ped", "Язвенная болезнь", "H. pylori, НПВС, кровотечение, перфорация"], ["thyro", "endo", "Тиреотоксикоз", "Грейвс, тиреоидиты, амиодарон, криз"], ["hypo", "endo", "Гипотиреоз", "Микседематозная кома и её «двойники»"], ["hypog", "endo", "Мужской гипогонадизм", "Синдромы Кальмана и Клайнфельтера"]];
const TOPOF = { hp: "ulcer", nsaid: "ulcer", bleed: "ulcer", perf: "ulcer", twin: "ulcer", graves: "thyro", subac: "thyro", ait: "thyro", afib: "thyro", relapse: "thyro", storm: "thyro", hypo1: "hypo", hypo2: "hypo", hypo3: "hypo", kalm: "hypog", kalm2: "hypog", klin: "hypog" };
let sec = "ped", tpc = "ulcer", home = true;
const topName = () => TOPICS.find((t) => t[0] === tpc)[2];
// Порядок случаев в теме у каждого свой и меняется после «Начать заново»: по номеру случая диагноз не угадать
let ORD = {};
const ordOf = (k) => ORD[k] != null ? ORD[k] : ORD[k] = Math.random();
const secIdx = () => window.CLASS ? CLASS.keys.map((k) => BASE.findIndex((b) => b.key === k)).filter((i) => i >= 0) : BASE.map((b, i) => TOPOF[b.key] === tpc ? i : -1).filter((i) => i >= 0).sort((a, b) => ordOf(BASE[a].key) - ordOf(BASE[b].key));
let CS, ST, cur = 0, revealed = false, finished = false;
function reset() {
  var _a;
  ORD = {};
  CS = BASE.map((_, i) => build(i));
  ST = CS.map(cxNew);
  cur = (_a = secIdx()[0]) != null ? _a : 0;
  revealed = false;
  finished = false;
  home = true;
  render();
}
const HKEY = "priem-hist-v1";
const TITLES = { hp: "Язва двенадцатиперстной кишки", nsaid: "Язва желудка от НПВС", bleed: "Язвенное кровотечение", perf: "Перфорация язвы", twin: "Двойник: аппендицит", graves: "Болезнь Грейвса", afib: "Тиреотоксикоз и мерцательная аритмия", relapse: "Рецидив болезни Грейвса", storm: "Тиреотоксический криз", subac: "Двойник: подострый тиреоидит", ait: "Двойник: амиодарон", hypo1: "Микседематозная кома", hypo2: "Двойник: септический шок", hypo3: "Двойник: синдром Шмидта", kalm: "Синдром Кальмана", kalm2: "Синдром Кальмана: бесплодие", klin: "Двойник: синдром Клайнфельтера" };
let HIST = { rec: [], badges: {}, name: "" };
try {
  const d = JSON.parse(localStorage.getItem(HKEY) || "null");
  if (d && Array.isArray(d.rec)) HIST = Object.assign(HIST, d);
} catch (e) {
}
const saveH = () => {
  try {
    localStorage.setItem(HKEY, JSON.stringify(HIST));
  } catch (e) {
  }
};
const secKeys = (id) => BASE.filter((b) => TOPOF[b.key] === id).map((b) => b.key);
const BADGES = [
  ["first", "🩺", "Первый приём", "Закончить любой случай", (X) => X.rec.length > 0],
  ["clean", "✨", "Чистая работа", "Закончить случай без единого осложнения", (X) => X.rec.some((r) => r.clean)],
  ["secclean", "🏆", "Тема без осложнений", "Пройти без осложнений все случаи одной темы", (X) => TOPICS.some(([id]) => {
    const ks = secKeys(id);
    return ks.length > 0 && ks.every((k) => X.rec.some((r) => r.k === k && r.clean));
  })],
  ["emer", "⚡", "Успел вовремя", "Экстренный случай без осложнений: время не потеряно", (X) => X.rec.some((r) => r.emer && r.clean)],
  ["twins", "🎭", "Раскусил двойников", "Поставить верный диагноз во всех случаях-«двойниках»", (X) => {
    const ks = BASE.filter((b) => b.twinNote).map((b) => b.key);
    return ks.length > 0 && ks.every((k) => X.rec.some((r) => r.k === k && r.dx));
  }],
  ["hc", "💀", "Хардкор на максимум", "Набрать все баллы в случае на хардкоре", (X) => X.rec.some((r) => r.hard && r.max > 0 && r.pts >= r.max)],
  ["grow", "📈", "Видно рост", "Улучшить оценку при повторном прохождении того же случая", (X) => BASE.some((b) => {
    const a = X.rec.filter((r) => r.k === b.key);
    return a.some((r, j) => a.slice(0, j).some((q) => q.st < r.st));
  })]
];
function recordAttempt(C, s) {
  if (s.rec || !s.out) return [];
  s.rec = true;
  if (!s.rate) s.rate = rate(C, s, s.out);
  HIST.rec.push({ k: C.B.key, n: C.first, hard: !!s.hard, st: s.rate.st, pts: s.pts, max: cxMax(C, s), sev: s.out.sev, clean: !s.out.I.length, T: s.out.T, emer: !!C.emer, dx: s.dx[0] === C.dx[0][2], at: Date.now() });
  if (HIST.rec.length > 300) HIST.rec = HIST.rec.slice(-300);
  const nb = [];
  BADGES.forEach((b) => {
    if (!HIST.badges[b[0]] && b[4](HIST)) {
      HIST.badges[b[0]] = Date.now();
      nb.push(b);
    }
  });
  saveH();
  // В занятии баллы считает сервер по журналу приёма (без журнала — приём начат в прежней версии игры)
  if (window.CLASS) CLASS.report(C.B.key, s.pts, s.log ? { v: 1, vi: C.vi, hard: !!s.hard, log: s.log } : null);
  return nb;
}
const stz = (n) => "★".repeat(n) + "☆".repeat(5 - n);
function histBlock(C) {
  const a = HIST.rec.filter((r) => r.k === C.B.key);
  if (!a.length) return "";
  return '<div class="cx-more hist"><h4>Журнал попыток · '.concat(TITLES[C.B.key] || "", "</h4>").concat(a.map((r, i) => "<div><b>".concat(i + 1, '-я попытка</b> — <span class="stz">').concat(stz(r.st), "</span> · ").concat(r.pts, " из ").concat(r.max).concat(r.hard ? " 💀" : "", " · ").concat(r.n).concat(i === a.length - 1 ? " <em>(сейчас)</em>" : "", "</div>")).join(""), "</div>");
}
function histBoard() {
  const L = secIdx();
  const rows = L.map((i) => {
    const k = BASE[i].key, a = HIST.rec.filter((r) => r.k === k);
    return a.length ? '<div class="hr"><b>'.concat(TITLES[k], "</b><span>").concat(a.slice(-6).map((r) => '<i class="ch r'.concat(r.st, '">').concat(r.st, "★").concat(r.hard ? "💀" : "", "</i>")).join("→"), "</span></div>") : "";
  }).join("");
  return rows ? '<div class="histb"><h4>📈 Рост по попыткам</h4>'.concat(rows, "</div>") : "";
}
function achView() {
  const n = Object.keys(HIST.badges).length;
  return '<div class="ref-back" id="achBack"><div class="ref"><button class="x" id="achX" type="button" aria-label="Закрыть">✕</button><h2>🏅 Достижения · '.concat(n, " из ").concat(BADGES.length, '</h2>\n  <div class="bg-grid">').concat(BADGES.map((b) => {
    const t = HIST.badges[b[0]];
    return '<div class="bg '.concat(t ? "on" : "", '"><span>').concat(t ? b[1] : "🔒", "</span><b>").concat(b[2], "</b><small>").concat(b[3], "</small>").concat(t ? "<em>".concat(new Date(t).toLocaleDateString("ru-RU"), "</em>") : "", "</div>");
  }).join(""), '</div>\n  <p class="ref-n">Всего завершённых приёмов: ').concat(HIST.rec.length, '.</p><button class="btn" id="achReset" type="button">Стереть журнал и достижения</button></div></div>');
}
function openAch() {
  closeModal();
  const d = document.createElement("div");
  d.id = "modal";
  d.innerHTML = achView();
  document.body.appendChild(d);
  $("achX").onclick = closeModal;
  $("achBack").onclick = (e) => {
    if (e.target.id === "achBack") closeModal();
  };
  $("achReset").onclick = () => {
    const b = $("achReset");
    if (b.dataset.c) {
      HIST = { rec: [], badges: {}, name: HIST.name };
      saveH();
      updAch();
      render();
      closeModal();
    } else {
      b.dataset.c = 1;
      b.textContent = "Точно стереть? Нажмите ещё раз";
    }
  };
}
function closeModal() {
  const m = $("modal");
  if (m) m.remove();
}
function updAch() {
  const e = $("achN");
  if (e) e.textContent = Object.keys(HIST.badges).length + "/" + BADGES.length;
}
const REF_NORM = '<table class="rt"><tr><th>Показатель</th><th>Норма</th></tr>\n<tr><td>ТТГ</td><td>0,4–4,0 мМЕ/л</td></tr><tr><td>св. Т4</td><td>10–22 пмоль/л</td></tr><tr><td>св. Т3</td><td>3,1–6,8 пмоль/л</td></tr>\n<tr><td>Объём щитовидной железы</td><td>до 18 см³ у женщин, до 25 см³ у мужчин</td></tr>\n<tr><td>Гемоглобин</td><td>женщины 120–140 г/л, мужчины 130–160 г/л</td></tr><tr><td>Лейкоциты</td><td>4–9 ×10⁹/л</td></tr>\n<tr><td>СОЭ</td><td>до 20 мм/ч у женщин, до 15 мм/ч у мужчин</td></tr><tr><td>СРБ</td><td>до 5 мг/л</td></tr>\n<tr><td>АЛТ, АСТ</td><td>до 40 Ед/л</td></tr><tr><td>Билирубин общий</td><td>до 21 мкмоль/л</td></tr>\n<tr><td>Калий</td><td>3,5–5,1 ммоль/л</td></tr><tr><td>Натрий</td><td>135–145 ммоль/л</td></tr><tr><td>Кальций общий</td><td>2,15–2,55 ммоль/л</td></tr>\n<tr><td>ЛГ (мужчины)</td><td>1,9–9,4 мМЕ/мл</td></tr><tr><td>ФСГ (мужчины)</td><td>1,0–10,5 мМЕ/мл (в разных лабораториях до 12–19)</td></tr>\n<tr><td>Тестостерон общий (мужчины)</td><td>8,6–29 нмоль/л</td></tr><tr><td>Пролактин (мужчины)</td><td>86–324 мМЕ/л</td></tr><tr><td>Объём яичка у взрослого</td><td>15–25 мл; до пубертата — до 3 мл</td></tr>\n<tr><td>Глюкоза натощак</td><td>3,9–5,5 ммоль/л</td></tr><tr><td>Температура</td><td>36,0–37,0 °C</td></tr><tr><td>SpO₂</td><td>95% и выше</td></tr>\n<tr><td>Шоковый индекс (ЧСС ÷ САД)</td><td>0,5–0,7; от 1,0 — выраженная кровопотеря</td></tr></table>\n<p class="ref-n">Нормы ориентировочные: в разных лабораториях и у детей они отличаются.</p>';
const REF_SCALES = '<h3>Шкала Бёрча — Вартофски (тиреотоксический криз)</h3>\n<table class="rt"><tr><th>Признак</th><th>Баллы</th></tr>\n<tr><td>Температура, °C: 37,2–37,7 / 37,8–38,2 / 38,3–38,8 / 38,9–39,4 / 39,5–39,9 / 40 и выше</td><td>5 / 10 / 15 / 20 / 25 / 30</td></tr>\n<tr><td>ЦНС: возбуждение / бред, психоз, вялость / судороги, кома</td><td>10 / 20 / 30</td></tr>\n<tr><td>Желудок и печень: тошнота, рвота, понос, боль в животе / необъяснимая желтуха</td><td>10 / 20</td></tr>\n<tr><td>ЧСС: 90–109 / 110–119 / 120–129 / 130–139 / 140 и больше</td><td>5 / 10 / 15 / 20 / 25</td></tr>\n<tr><td>Сердечная недостаточность: отёки голеней / влажные хрипы в нижних отделах / отёк лёгких</td><td>5 / 10 / 15</td></tr>\n<tr><td>Фибрилляция предсердий</td><td>10</td></tr><tr><td>Провоцирующий фактор</td><td>10</td></tr></table>\n<p class="ref-n">Меньше 25 — криз маловероятен; 25–44 — угрожающий криз; 45 и больше — криз.</p>\n<h3>Шкала CHA₂DS₂-VASc (инсульт при фибрилляции предсердий)</h3>\n<table class="rt"><tr><th>Признак</th><th>Баллы</th></tr><tr><td>Сердечная недостаточность</td><td>1</td></tr><tr><td>Артериальная гипертензия</td><td>1</td></tr><tr><td>Возраст 75 лет и старше</td><td>2</td></tr>\n<tr><td>Сахарный диабет</td><td>1</td></tr><tr><td>Инсульт, ТИА или тромбоэмболия в прошлом</td><td>2</td></tr><tr><td>Сосудистое заболевание (инфаркт, атеросклероз бляшек)</td><td>1</td></tr>\n<tr><td>Возраст 65–74 года</td><td>1</td></tr><tr><td>Женский пол</td><td>1</td></tr></table>\n<p class="ref-n">Антикоагулянт обычно рекомендуют мужчинам от 2 баллов и женщинам от 3 баллов.</p>\n<h3>Эрадикация H. pylori (общая схема)</h3>\n<p class="ref-n">Ингибитор протонной помпы + два антибиотика (например, амоксициллин и кларитромицин или метронидазол), 14 дней. Контроль — через 4–6 недель после лечения.</p>';
function openRef() {
  closeModal();
  const d = document.createElement("div");
  d.id = "modal";
  d.innerHTML = '<div class="ref-back" id="refBack"><div class="ref"><button class="x" id="refX" type="button" aria-label="Закрыть">✕</button><h2>📖 Справочник</h2>\n  <div class="tabs"><button class="btn on" data-rt="n" type="button">Нормы</button><button class="btn" data-rt="s" type="button">Шкалы и схемы</button></div>\n  <div id="rp-n">'.concat(REF_NORM, '</div><div id="rp-s" style="display:none">').concat(REF_SCALES, "</div></div></div>");
  document.body.appendChild(d);
  $("refX").onclick = closeModal;
  $("refBack").onclick = (e) => {
    if (e.target.id === "refBack") closeModal();
  };
  d.querySelectorAll("[data-rt]").forEach((b) => b.onclick = () => {
    d.querySelectorAll("[data-rt]").forEach((x) => x.classList.toggle("on", x === b));
    $("rp-n").style.display = b.dataset.rt === "n" ? "" : "none";
    $("rp-s").style.display = b.dataset.rt === "s" ? "" : "none";
  });
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeModal();
});
const SAVE_KEY = window.CLASS ? "priem-class-progress-" + CLASS.code : "priem-progress-v1";
const hash = (t) => {
  let x = 5381;
  for (let i = 0; i < t.length; i++) x = (x << 5) + x + t.charCodeAt(i) | 0;
  return String(x);
};
const SIG = BASE.map((B) => hash(JSON.stringify(B)));
let saveOff = false;
function save() {
  if (saveOff) return;
  try {
    const cases = {};
    CS.forEach((C, i) => {
      const _a = C, { B, events } = _a, plain = __objRest(_a, ["B", "events"]);
      cases[C.B.key] = { sig: SIG[i], C: plain, s: ST[i], lv: lastVar[i] };
    });
    localStorage.setItem(SAVE_KEY, JSON.stringify({ sec, top: tpc, curKey: CS[cur].B.key, finished, cases, ord: ORD }));
  } catch (e) {
  }
}
function load() {
  var _a;
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY) || "null");
    if (!d || !d.cases) return false;
    ORD = d.ord && typeof d.ord === "object" ? d.ord : {};
    let any = false;
    CS = BASE.map((B, i) => {
      var _a2;
      const c = d.cases[B.key];
      if (c && c.sig === SIG[i] && c.C && c.s) {
        any = true;
        lastVar[i] = (_a2 = c.lv) != null ? _a2 : -1;
        return E.fixLoaded(__spreadProps(__spreadValues({}, c.C), { bi: i, B, events: B.events || [] }));
      }
      return null;
    });
    if (!any) return false;
    ST = CS.map((C, i) => C ? Object.assign(cxNew(), d.cases[BASE[i].key].s, { pain: null }) : null);
    CS.forEach((C, i) => {
      if (!C) {
        CS[i] = build(i);
        ST[i] = cxNew();
      }
    });
    {
      const tp = TOPICS.find((x) => x[0] === d.top) || TOPICS.find((x) => x[1] === d.sec);
      if (tp) {
        tpc = tp[0];
        sec = tp[1];
      }
    }
    const ci = BASE.findIndex((B) => B.key === d.curKey);
    cur = ci >= 0 && TOPOF[BASE[ci].key] === tpc ? ci : (_a = secIdx()[0]) != null ? _a : 0;
    revealed = false;
    finished = !!d.finished && secIdx().length > 0 && secIdx().every((i) => ST[i].ph >= 5);
    return true;
  } catch (e) {
    return false;
  }
}
function replay(i) {
  CS[i] = build(i);
  ST[i] = cxNew();
  revealed = false;
  finished = false;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
const cxDone = (i) => ST[i].ph >= 5;
const tname = (t) => "Случай ".concat(Math.max(0, secIdx().indexOf(t)) + 1);
/** «⏱ +N мин» над монитором, когда действие заняло время (ход времени считает движок: E.advance) */
function flyTime(min) {
  const m = $("mon");
  if (m) {
    const r = m.getBoundingClientRect();
    fly("⏱ +".concat(min, " мин"), [r.left + r.width / 2, r.top + 20], "time");
  }
}
function chooseEv(C, s, j) {
  const r = E.chooseEv(C, s, j);
  if (!r) return;
  const b = document.querySelector('[data-ev="'.concat(j, '"]'));
  showPts(r.pts, b ? pt(b) : [innerWidth / 2, innerHeight / 2]);
  render();
}
function evView(C, s) {
  const e = C.events.find((e2) => e2.id === s.ev.id), T = C.onset + s.t;
  const opts = s.fb ? "" : '<div class="opts">'.concat(e.opts.map((o, j) => '<button type="button" data-ev="'.concat(j, '">').concat(o[0], "</button>")).join(""), "</div>");
  let fb = "";
  if (s.fb) {
    const vis = !s.hard;
    fb = '<div class="fb '.concat(vis ? s.fb.grade : "hid", '">').concat(vis ? { best: "✓ Лучшее решение. ", ok: "Допустимо. ", bad: "✗ Неудачно. ", danger: "⚠ Опасно! " }[s.fb.grade] + s.fb.why : "Решение принято: «" + s.fb.label + "». Чем оно обернётся — узнаете в конце.", "\n      ").concat(s.fb.time ? "<br>⏱ Ушло ещё ".concat(s.fb.time, " мин.") : "", '</div><div class="opts" style="margin-top:14px"><button type="button" id="evOk" style="text-align:center;background:var(--accent);border-color:var(--accent);color:#fff">Продолжить приём →</button></div>');
  }
  return '<div class="ev-back"><div class="ev"><div class="when">⚡ '.concat(C.B.clock, ": ").concat(fmt(T), "</div><h3>").concat(e.title, "</h3><p>").concat(s.ev.text, "</p>").concat(s.ev.vl ? '<div class="vl">'.concat(s.ev.vl, "</div>") : "").concat(opts).concat(fb, "</div></div>");
}
/* ---------- Снимки: ЭКГ, кариограмма, сцинтиграфия, МРТ, рентген. Рисуются по тексту результата ---------- */
const IMG_T = { ecg: "Лента ЭКГ", karyo: "Кариограмма", scint: "Сцинтиграмма", mrihyp: "МРТ, фронтальный срез", xray: "Рентгенограмма стоя" };
const hasImg = (id, txt) => !!IMG_T[id] && !!txt && txt !== "—";
const rng = (seed) => {
  let a = seed | 0 || 1;
  return () => {
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
};
const strSeed = (t) => {
  let x = 5381;
  for (let i = 0; i < t.length; i++) x = (x << 5) + x + t.charCodeAt(i) | 0;
  return x;
};
function ecgSvg(txt, R) {
  const af = /фибрилляц|мерцател/i.test(txt), low = /низк\S* вольтаж/i.test(txt), stt = /ST/i.test(txt), peak = /остроконечн/i.test(txt);
  const m = txt.match(/\d{2,3}/), n = m ? +m[0] : 0;
  const rate = n >= 25 && n <= 250 ? n : /бради/i.test(txt) ? 48 : /тахи/i.test(txt) ? 110 : 72;
  const W = 790, PX = 125, MV = 50, SEC = 6, rows = [100, 240];
  const g = (t, c, w) => Math.exp(-((t - c) * (t - c)) / (2 * w * w));
  const beats = [];
  let t = 0.3 + R() * 0.2;
  const rr0 = 60 / rate;
  while (t < SEC * 2 + 1) {
    beats.push(t);
    t += af ? Math.max(0.3, rr0 * (1 + (R() + R() + R() - 1.5) * 0.55)) : rr0 * (1 + (R() - 0.5) * 0.04);
  }
  const amp = low ? 0.32 : 1, ph = [R() * 6, R() * 6, R() * 6];
  const val = (x) => {
    let v = 0;
    if (af) v += 0.035 * Math.sin(x * 2 * Math.PI * 5.3 + ph[0]) + 0.028 * Math.sin(x * 2 * Math.PI * 7.1 + ph[1]) + 0.02 * Math.sin(x * 2 * Math.PI * 9.4 + ph[2]);
    for (let i = 0; i < beats.length; i++) {
      const b = beats[i], d = x - b;
      if (d < -0.3 || d > 0.6) continue;
      const rr = (beats[i + 1] || b + rr0) - b, qt = Math.min(0.42, 0.39 * Math.sqrt(Math.max(0.3, rr))), tc = b + qt * 0.68;
      if (!af) v += 0.13 * g(x, b - 0.16, 0.022);
      v += -0.09 * g(x, b - 0.026, 0.008) + 1.15 * g(x, b, 0.0095) - 0.26 * g(x, b + 0.028, 0.0095);
      v += (peak ? 0.78 : stt ? 0.07 : 0.27) * g(x, tc, peak ? 0.026 : 0.05);
      if (stt) v -= 0.11 * g(x, b + 0.11, 0.045);
    }
    return v * amp;
  };
  const strip = (row, t0) => {
    let d = "";
    for (let i = 0; i <= SEC * 250; i++) {
      const x = i / 250;
      d += (i ? "L" : "M") + (30 + x * PX).toFixed(1) + " " + (rows[row] - val(t0 + x) * MV).toFixed(1);
    }
    return '<path d="' + d + '" fill="none" stroke="#17181c" stroke-width="1.35" stroke-linejoin="round"/>';
  };
  const cal = (y) => '<path d="M6 ' + y + " h5 v-" + MV + " h12 v" + MV + ' h5" fill="none" stroke="#17181c" stroke-width="1.35"/>';
  return '<svg viewBox="0 0 ' + W + ' 300" role="img" aria-label="Лента ЭКГ"><defs><pattern id="ecgS" width="5" height="5" patternUnits="userSpaceOnUse"><path d="M5 0H0V5" fill="none" stroke="#F3B9B2" stroke-width=".5"/></pattern><pattern id="ecgB" width="25" height="25" patternUnits="userSpaceOnUse"><rect width="25" height="25" fill="url(#ecgS)"/><path d="M25 0H0V25" fill="none" stroke="#E58F86" stroke-width="1"/></pattern></defs><rect width="' + W + '" height="300" fill="#FFF6F1"/><rect width="' + W + '" height="300" fill="url(#ecgB)"/>' + cal(rows[0]) + cal(rows[1]) + strip(0, 0) + strip(1, SEC) + '<text x="34" y="26" font-size="15" font-weight="700" fill="#17181c" font-family="sans-serif">II</text><text x="' + (W - 8) + '" y="292" text-anchor="end" font-size="12" fill="#7a3b35" font-family="sans-serif">25 мм/с · 10 мм/мВ · большая клетка 0,2 с</text></svg>';
}
const CHR = [[8.4, 0.48], [8, 0.39], [6.8, 0.47], [6.3, 0.29], [6.1, 0.29], [5.8, 0.39], [5.4, 0.39], [4.9, 0.34], [4.8, 0.35], [4.6, 0.34], [4.6, 0.4], [4.5, 0.3], [3.7, 0.17], [3.6, 0.17], [3.5, 0.17], [3.4, 0.41], [3.3, 0.34], [2.9, 0.31], [2.7, 0.47], [2.6, 0.45], [1.9, 0.28], [2, 0.28]];
function karyoSvg(txt, R, marks) {
  const iso = /i\(X\)/i.test(txt);
  const sex = iso ? ["X", "iX", "Y"] : /47,XXY/i.test(txt) ? ["X", "X", "Y"] : /46,XX\b/i.test(txt) ? ["X", "X"] : /45,X\b/i.test(txt) ? ["X"] : ["X", "Y"];
  const K = 9.6;
  const one = (x, base, len, ci, seed, sym) => {
    const L = len * K, p = L * ci, q = L - p, w = 11, B = rng(seed), rot = (R() - 0.5) * 14;
    const arm = (y0, h, mirror) => {
      let o = '<rect x="' + (x - w / 2) + '" y="' + y0 + '" width="' + w + '" height="' + h + '" rx="5" fill="#8d929c"/>';
      const bands = [];
      let y = 3;
      while (y < h - 5) {
        const bh = 2 + B() * 5, dark = B() > 0.45;
        bands.push([y, Math.min(bh, h - 4 - y), dark]);
        y += bh + 1.5 + B() * 3;
      }
      bands.forEach(([by, bh, dark]) => {
        if (bh < 1.2) return;
        const yy = mirror ? y0 + h - by - bh : y0 + by;
        o += '<rect x="' + (x - w / 2 + 0.6) + '" y="' + yy.toFixed(1) + '" width="' + (w - 1.2) + '" height="' + bh.toFixed(1) + '" fill="' + (dark ? "#33363d" : "#d6dae0") + '"/>';
      });
      return o;
    };
    const top = base - L - 3;
    return '<g transform="rotate(' + rot.toFixed(1) + " " + x + " " + (base - L / 2) + ')">' + arm(top, p, true) + '<rect x="' + (x - 3) + '" y="' + (top + p - 0.5) + '" width="6" height="4" fill="#6d727c"/>' + (sym ? arm(top + p + 3, q, false).replace(/#8d929c/, "#8d929c") : arm(top + p + 3, q, false)) + "</g>";
  };
  let o = "", x = 40, row = 0;
  const bases = [118, 232, 336, 432], rowsOf = [[0, 5], [5, 12], [12, 18], [18, 22]];
  rowsOf.forEach(([a, b], r) => {
    x = 46;
    const step = r === 0 ? 150 : r === 1 ? 106 : r === 2 ? 124 : 96;
    for (let i = a; i < b; i++) {
      o += one(x, bases[r], CHR[i][0], CHR[i][1], 100 + i) + one(x + 19, bases[r], CHR[i][0], CHR[i][1], 100 + i);
      o += '<text x="' + (x + 9.5) + '" y="' + (bases[r] + 17) + '" text-anchor="middle" font-size="13" fill="#3b3f47" font-family="sans-serif">' + (i + 1) + "</text>";
      x += step;
    }
    row = r;
  });
  const sx = 500, by = bases[3];
  const xs = sex.filter((c) => c !== "Y"), ys = sex.filter((c) => c === "Y");
  let cx = sx;
  xs.forEach((c) => {
    o += c === "iX" ? one(cx, by, 6.1, 0.5, 777, true) : one(cx, by, 5.1, 0.4, 555);
    cx += 19;
  });
  const xl = (sx + cx - 19) / 2;
  o += '<text x="' + xl + '" y="' + (by + 17) + '" text-anchor="middle" font-size="13" fill="#3b3f47" font-family="sans-serif">X</text>';
  let yx = cx + 46;
  const y0 = yx;
  ys.forEach(() => {
    o += one(yx, by, 2.2, 0.3, 666);
    yx += 19;
  });
  if (ys.length) o += '<text x="' + (y0 + yx - 19) / 2 + '" y="' + (by + 17) + '" text-anchor="middle" font-size="13" fill="#3b3f47" font-family="sans-serif">Y</text>';
  if (marks) o += '<rect x="' + (sx - 18) + '" y="' + (by - 68) + '" width="' + (yx - sx + 22) + '" height="92" rx="12" fill="none" stroke="#E4572E" stroke-width="2.5" stroke-dasharray="7 5"/><text x="' + (yx + 12) + '" y="' + (by - 30) + '" font-size="13" font-weight="700" fill="#E4572E" font-family="sans-serif">половые хромосомы</text>';
  return '<svg viewBox="0 0 790 460" role="img" aria-label="Кариограмма"><rect width="790" height="460" fill="#F4F5F7"/>' + o + '<text x="782" y="20" text-anchor="end" font-size="12" fill="#6b707a" font-family="sans-serif">G-окраска, раскладка по парам</text></svg>';
}
function scintSvg(txt, R) {
  const none = /отсутств|не накаплива|резко сниж/i.test(txt), hot = /узел|узл|очаг/i.test(txt), high = /повышен|усилен/i.test(txt);
  const k = none ? 0.1 : high ? 1 : 0.85, s = none ? 0.85 : high ? 1.18 : 1.05;
  let dots = "";
  const nb = none ? 900 : 420;
  for (let i = 0; i < nb; i++) dots += '<circle cx="' + (R() * 520).toFixed(0) + '" cy="' + (R() * 420).toFixed(0) + '" r="' + (0.7 + R() * 1.1).toFixed(1) + '" fill="#ffb347" opacity="' + ((none ? 0.3 : 0.14) + R() * 0.2).toFixed(2) + '"/>';
  const lobe = (cx, rot) => '<ellipse cx="' + cx + '" cy="235" rx="' + 44 * s + '" ry="' + 92 * s + '" fill="url(#scG)" opacity="' + k + '" transform="rotate(' + rot + " " + cx + ' 235)"/>';
  const spot = hot ? '<circle cx="212" cy="262" r="34" fill="url(#scG)"/>' : "";
  const sal = none ? 0.75 : 0.22;
  return '<svg viewBox="0 0 520 420" role="img" aria-label="Сцинтиграмма щитовидной железы"><defs><radialGradient id="scG"><stop offset="0" stop-color="#fffbe0"/><stop offset=".35" stop-color="#ffd23f"/><stop offset=".7" stop-color="#f0541e"/><stop offset="1" stop-color="#7a0f12" stop-opacity="0"/></radialGradient><filter id="scB"><feGaussianBlur stdDeviation="7"/></filter></defs><rect width="520" height="420" fill="#07080c"/><g filter="url(#scB)">' + '<ellipse cx="150" cy="70" rx="34" ry="24" fill="url(#scG)" opacity="' + sal + '"/><ellipse cx="370" cy="70" rx="34" ry="24" fill="url(#scG)" opacity="' + sal + '"/>' + lobe(208, 8) + lobe(312, -8) + '<ellipse cx="260" cy="285" rx="' + 46 * s + '" ry="' + 20 * s + '" fill="url(#scG)" opacity="' + k * 0.8 + '"/>' + spot + "</g>" + dots + '<text x="16" y="30" font-size="20" font-weight="700" fill="#e9edf5" font-family="sans-serif">R</text><text x="490" y="30" font-size="20" font-weight="700" fill="#e9edf5" font-family="sans-serif">L</text><path d="M252 392 h16 M260 384 v16" stroke="#e9edf5" stroke-width="2"/><text x="274" y="398" font-size="12" fill="#9aa3b5" font-family="sans-serif">яремная вырезка</text><text x="16" y="408" font-size="12" fill="#9aa3b5" font-family="sans-serif">⁹⁹ᵐTc-пертехнетат, вид спереди</text></svg>';
}
function mriSvg(txt, R, marks) {
  const absent = /отсутств|не видн|не визуализ/i.test(txt);
  let noise = "";
  for (let i = 0; i < 520; i++) noise += '<circle cx="' + (40 + R() * 440).toFixed(0) + '" cy="' + (20 + R() * 420).toFixed(0) + '" r="' + (0.6 + R()).toFixed(1) + '" fill="#fff" opacity="' + (0.03 + R() * 0.07).toFixed(2) + '"/>';
  const lobe = (sx) => {
    const X = (v) => 260 + sx * v;
    let o = '<path d="M' + X(6) + " 78 C" + X(60) + " 52 " + X(150) + " 78 " + X(162) + " 150 C" + X(170) + " 200 " + X(150) + " 232 " + X(112) + " 236 C" + X(84) + " 239 " + X(58) + " 236 " + X(40) + " 243 C" + X(26) + " 248 " + X(12) + " 247 " + X(6) + ' 240 Z" fill="#9a9a9a"/>';
    o += '<path d="M' + X(30) + " 108 C" + X(70) + " 90 " + X(128) + " 110 " + X(134) + " 156 C" + X(138) + " 196 " + X(110) + " 214 " + X(70) + " 212 C" + X(44) + " 210 " + X(28) + " 190 " + X(26) + ' 150 Z" fill="#5c5c5c"/>';
    [[52, 70, 60, 100], [96, 72, 98, 104], [138, 104, 118, 124], [156, 160, 128, 164], [142, 214, 118, 200], [84, 236, 80, 212]].forEach(([a, b, c, d]) => {
      o += '<path d="M' + X(a) + " " + b + " Q" + X((a + c) / 2 + 6) + " " + ((b + d) / 2 - 4) + " " + X(c) + " " + d + '" stroke="#e8e8e8" stroke-width="3" fill="none" stroke-linecap="round"/>';
    });
    if (!absent) o += '<path d="M' + X(34) + " 243 Q" + X(38) + " 228 " + X(32) + ' 214" stroke="#eeeeee" stroke-width="3" fill="none" stroke-linecap="round"/>';
    return o;
  };
  const orbit = (sx) => {
    const cx = 260 + sx * 112;
    return '<circle cx="' + cx + '" cy="306" r="50" fill="#b9b9b9"/><ellipse cx="' + cx + '" cy="268" rx="26" ry="8" fill="#4a4a4a"/><ellipse cx="' + cx + '" cy="344" rx="26" ry="8" fill="#4a4a4a"/><ellipse cx="' + (cx - sx * 38) + '" cy="306" rx="8" ry="24" fill="#4a4a4a"/><ellipse cx="' + (cx + sx * 38) + '" cy="306" rx="8" ry="22" fill="#4a4a4a"/><circle cx="' + cx + '" cy="306" r="11" fill="#eeeeee"/><circle cx="' + cx + '" cy="306" r="6.5" fill="#555"/>';
  };
  const bulb = (sx) => '<ellipse cx="' + (260 + sx * 19) + '" cy="254" rx="15" ry="10" fill="#f4f4f4"/><ellipse cx="' + (260 + sx * 19) + '" cy="254" rx="8.5" ry="5" fill="#7c7c7c"/>';
  let o = '<ellipse cx="260" cy="232" rx="222" ry="214" fill="#d0d0d0"/><ellipse cx="260" cy="232" rx="206" ry="198" fill="#1c1c1c"/><ellipse cx="260" cy="228" rx="194" ry="186" fill="#dedede"/><path d="M66 228 A194 186 0 0 1 454 228 L454 470 L66 470 Z" fill="#262626"/><path d="M78 250 A182 176 0 0 1 442 250 Z" fill="#cfcfcf"/>';
  o += lobe(-1) + lobe(1) + '<rect x="257" y="60" width="6" height="184" fill="#f0f0f0"/><path d="M84 246 H436 V264 H84Z" fill="#1d1d1d"/>';
  o += '<rect x="196" y="262" width="128" height="180" fill="#0c0c0c"/><rect x="257.5" y="266" width="5" height="176" fill="#8a8a8a"/>';
  [[-1, 284], [1, 284], [-1, 318], [1, 318]].forEach(([sx, y]) => {
    o += '<path d="M' + (260 + sx * 60) + " " + y + " h" + -sx * 44 + '" stroke="#6f6f6f" stroke-width="2.5"/>';
  });
  o += '<ellipse cx="226" cy="392" rx="20" ry="30" fill="#8c8c8c"/><ellipse cx="294" cy="392" rx="20" ry="30" fill="#8c8c8c"/>' + orbit(-1) + orbit(1);
  if (!absent) o += bulb(-1) + bulb(1);
  let mk = "";
  if (marks) mk = '<path d="M150 292 L226 262 M370 292 L294 262" stroke="#FFD84D" stroke-width="3" stroke-linecap="round"/><path d="M226 262 l-13 -1 l5 11z M294 262 l13 -1 l-5 11z" fill="#FFD84D"/>';
  return '<svg viewBox="0 0 520 460" role="img" aria-label="МРТ головного мозга, фронтальный срез"><defs><filter id="mrB"><feGaussianBlur stdDeviation="2.1"/></filter></defs><rect width="520" height="460" fill="#050505"/><g filter="url(#mrB)">' + o + "</g>" + noise + mk + '<text x="14" y="28" font-size="18" font-weight="700" fill="#e6e6e6" font-family="sans-serif">R</text><text x="492" y="28" font-size="18" font-weight="700" fill="#e6e6e6" font-family="sans-serif">L</text><text x="14" y="448" font-size="12" fill="#b5b5b5" font-family="sans-serif">Т2, фронтальный срез через глазницы и переднюю черепную ямку</text></svg>';
}
function xraySvg(txt, R, marks) {
  const free = /свободн\S* газ/i.test(txt) && !/нет|не выявл|не обнаруж/i.test(txt);
  let o = '<rect x="40" y="0" width="360" height="520" fill="#8f8f8f"/>';
  o += '<path d="M70 0 H206 V150 C170 118 110 122 70 168Z" fill="#161616"/><path d="M234 0 H370 V196 C330 150 270 146 234 178Z" fill="#161616"/>';
  o += free ? '<path d="M70 196 C112 152 170 150 206 178 V300 C150 330 100 310 70 262Z" fill="#b4b4b4"/><path d="M70 168 C110 122 170 118 206 150 V178 C170 150 112 152 70 196Z" fill="#0a0a0a"/><path d="M70 168 C110 122 170 118 206 150" stroke="#d8d8d8" stroke-width="4" fill="none"/>' : '<path d="M70 168 C110 122 170 118 206 150 V300 C150 330 100 310 70 262Z" fill="#b4b4b4"/>';
  o += '<path d="M246 196 C262 168 322 166 350 196 C352 214 248 214 246 196Z" fill="#1a1a1a"/><rect x="246" y="204" width="104" height="26" fill="#9d9d9d"/>';
  for (let i = 0; i < 9; i++) o += '<rect x="198" y="' + (8 + i * 54) + '" width="44" height="42" rx="6" fill="#d9d9d9"/>';
  for (let i = 0; i < 5; i++) {
    const y = 20 + i * 34;
    o += '<path d="M200 ' + y + " C150 " + (y - 14) + " 90 " + (y + 6) + " 62 " + (y + 46) + '" stroke="#c4c4c4" stroke-width="7" fill="none"/><path d="M240 ' + y + " C290 " + (y - 14) + " 350 " + (y + 6) + " 378 " + (y + 46) + '" stroke="#c4c4c4" stroke-width="7" fill="none"/>';
  }
  for (let i = 0; i < 9; i++) o += '<ellipse cx="' + (95 + R() * 250).toFixed(0) + '" cy="' + (300 + R() * 120).toFixed(0) + '" rx="' + (14 + R() * 20).toFixed(0) + '" ry="' + (9 + R() * 10).toFixed(0) + '" fill="#3a3a3a" opacity=".75"/>';
  o += '<path d="M52 520 C52 430 120 410 176 452 L196 520Z" fill="#d2d2d2"/><path d="M388 520 C388 430 320 410 264 452 L244 520Z" fill="#d2d2d2"/>';
  const mk = marks && free ? '<path d="M112 232 L128 176" stroke="#FFD84D" stroke-width="3" stroke-linecap="round"/><path d="M128 176 l3 13 l-11 -3z" fill="#FFD84D"/>' : "";
  return '<svg viewBox="0 0 440 520" role="img" aria-label="Обзорная рентгенограмма стоя"><defs><filter id="xrB"><feGaussianBlur stdDeviation="3.2"/></filter></defs><rect width="440" height="520" fill="#050505"/><g filter="url(#xrB)">' + o + "</g>" + mk + '<text x="14" y="28" font-size="18" font-weight="700" fill="#e6e6e6" font-family="sans-serif">R</text><text x="432" y="22" text-anchor="end" font-size="12" fill="#e6e6e6" font-family="sans-serif">стоя, с куполами диафрагмы</text></svg>';
}
function imgSvg(id, txt, name, marks) {
  const R = rng(strSeed(id + txt + name));
  return id === "ecg" ? ecgSvg(txt, R) : id === "karyo" ? karyoSvg(txt, R, marks) : id === "scint" ? scintSvg(txt, R) : id === "mrihyp" ? mriSvg(txt, R, marks) : xraySvg(txt, R, marks);
}
const blind = (s, id) => !shown(s) && hasImg(id, s.tx[id]);
const txView = (s, id) => blind(s, id) ? "🖼 снимок выдан без описания — оцените сами" : s.tx[id];
function openImg(C, s, id) {
  closeModal();
  const T = TESTS.find((t) => t[0] === id), txt = s.tx[id], hid = blind(s, id);
  const d = document.createElement("div");
  d.id = "modal";
  d.innerHTML = '<div class="ref-back" id="refBack"><div class="ref imgm"><button class="x" id="refX" type="button" aria-label="Закрыть">✕</button><h2>'.concat(T[1], '</h2><div class="imgw">').concat(imgSvg(id, txt, C.name, !hid), '</div><p class="imgc">').concat(hid ? "💀 Хардкор: заключения нет. Оцените снимок сами — описание появится в разборе после приёма." : "<b>Заключение:</b> " + txt + ". " + (shown(s) ? C.tests[id][2] : ""), '</p><p class="ref-n">').concat(IMG_T[id], ". Учебный рисунок: построен по результату исследования, а не снят с пациента.</p></div></div>");
  document.body.appendChild(d);
  $("refX").onclick = closeModal;
  $("refBack").onclick = (e) => {
    if (e.target.id === "refBack") closeModal();
  };
}
/* ---------- Повторный визит: шаги после подписанных назначений (список визитов — fuList из движка) ---------- */
function fuView(C, s, f) {
  const hid = !shown(s);
  const labs = f.labs && f.labs.length ? '<table class="rt fu-t"><tr><th>Показатель</th><th>Сейчас</th><th>Было</th></tr>'.concat(f.labs.map(([n, v, was, m]) => "<tr><td>".concat(n, '</td><td class="').concat(!hid && m ? "fu-m" : "", '">').concat(v).concat(!hid && m ? " " + m : "", "</td><td>").concat(was || "—", "</td></tr>")).join(""), "</table>") : "";
  let tail;
  if (s.fuFb) {
    const g = s.fuFb.grade;
    tail = '<div class="fb '.concat(hid ? "hid" : g, '">').concat(hid ? "Решение принято: «" + s.fuFb.label + "». Чем оно обернётся — узнаете в конце." : { best: "✓ Лучшее решение. ", ok: "Допустимо. ", bad: "✗ Неудачно. ", danger: "⚠ Опасно! " }[g] + s.fuFb.why, '</div><div class="cx-foot"><button class="btn primary" id="cxFuNext" type="button">Дальше →</button></div>');
  } else tail = '<div class="opts">'.concat(f.opts.map((o, j) => '<button type="button" data-fu="'.concat(j, '">').concat(o[0], "</button>")).join(""), "</div>");
  return '<div class="cx-h"><b>🔁 Повторный визит</b><span>'.concat(f.when, '</span></div><div class="fu"><p>').concat(fill(f.text, C, s), "</p>").concat(labs, '<div class="fu-q">').concat(f.q || "Что делаете?", "</div>").concat(tail, "</div>");
}
/** Конец приёма на экране. Сам конец (исход, удвоение в хардкоре) уже сделал движок: E.finish или E.fuNext */
function finishCase(C, s, p) {
  if (s.hard) {
    fly("💀 ×2 → " + s.pts, p).style.color = s.pts >= 0 ? "var(--good)" : "var(--bad)";
  }
  const nb = recordAttempt(C, s);
  s.newB = nb.map((b2) => b2[1] + " " + b2[2]);
  if (nb.length) say("🏅 Новое достижение", nb.map((b2) => b2[2]).join(", "));
  updAch();
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function monitor(C, s) {
  const v = vitals(C, s), T = C.onset + s.t;
  const hrc = v.hr >= 140 ? "d" : v.hr >= 125 ? "w" : v.hr < 45 ? "d" : v.hr < 55 ? "w" : "", bpc = v.sys < 80 ? "d" : v.sys < 95 ? "w" : "", spc = v.spo2 < 93 ? "d" : v.spo2 < 95 ? "w" : "";
  const beat = (60 / v.hr).toFixed(2);
  const wave = "M0 22 H20 l4 -4 l4 4 H38 l3 4 l5 -22 l5 28 l4 -8 H70 q6 -8 12 0 H100";
  let w = "";
  for (let i = 0; i < 6; i++) w += '<path d="'.concat(wave, '" transform="translate(').concat(i * 100, ' 0)" fill="none" stroke="#45E58A" stroke-width="2"/>');
  return '<div class="mon" id="mon"><div class="mon-t"><span>'.concat(C.B.clock, "</span><b>⏱ ").concat(fmt(T), '</b></div>\n    <div class="mon-g"><div class="v ').concat(hrc, '"><small>ЧСС</small><b><i class="hb" style="animation-duration:').concat(beat, 's">♥</i> ').concat(v.hr, '</b></div>\n    <div class="v bp ').concat(bpc, '"><small>АД</small><b>').concat(v.bp, '</b></div><div class="v sp ').concat(spc, '"><small>SpO₂</small><b>').concat(v.spo2, "%</b></div>\n    ").concat(v.t != null ? '<div class="v tt '.concat(v.t < 34.5 ? "d" : v.t >= 38.5 || v.t < 36 ? "w" : "", '"><small>t°</small><b>').concat(v.t.toFixed(1).replace(".", ","), "</b></div>") : '<div class="v"><small>ЧД</small><b>'.concat(Math.round(20 + s.t / 12), "</b></div>"), '</div>\n    <svg class="ecg" viewBox="0 0 400 42" preserveAspectRatio="none"><g style="animation-duration:').concat(beat, 's">').concat(w, "</g></svg></div>");
}
function face(m) {
  const E = "#1B1B1B";
  if (m === "pain") return '<path d="M-11 -6 L-4 -3 L-11 0 M11 -6 L4 -3 L11 0" stroke="'.concat(E, '" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="M-13 -12 L-4 -9 M13 -12 L4 -9" stroke="').concat(E, '" stroke-width="2.4" stroke-linecap="round"/><ellipse cx="0" cy="10" rx="5" ry="4.5" fill="').concat(E, '"/><path d="M14 -4 q3 5 0 8 q-3 -3 0 -8z" fill="#7EC8F0"/>');
  let s = '<circle cx="-7" cy="-3" r="3.4" fill="'.concat(E, '"/><circle cx="7" cy="-3" r="3.4" fill="').concat(E, '"/>');
  if (m === "sad") return s + '<path d="M-12 -11 L-3 -8 M12 -11 L3 -8" stroke="'.concat(E, '" stroke-width="2.4" stroke-linecap="round"/><path d="M-7 11 Q0 4 7 11" stroke="').concat(E, '" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M12 0 q3 5 0 8 q-3 -3 0 -8z" fill="#7EC8F0"/>');
  return s + '<path d="M-7 5 Q0 13 7 5" stroke="'.concat(E, '" stroke-width="2.4" fill="none" stroke-linecap="round"/><circle cx="-12" cy="4" r="3" fill="#F28B95" opacity=".6"/><circle cx="12" cy="4" r="3" fill="#F28B95" opacity=".6"/>');
}
function patient(mood, girl, size = 72) {
  const hair = girl ? '<path d="M-58 -20 C-60 -76 60 -76 58 -20 C44 -46 -44 -46 -58 -20Z" fill="#4A2A1A"/><circle cx="-62" cy="6" r="16" fill="#4A2A1A"/><circle cx="62" cy="6" r="16" fill="#4A2A1A"/><circle cx="-50" cy="-8" r="6" fill="#E4572E"/><circle cx="50" cy="-8" r="6" fill="#E4572E"/>' : '<path d="M-46 -32 C-40 -74 40 -74 46 -32 C30 -48 -30 -48 -46 -32Z" fill="#3B2A20"/>';
  return { hair, svg: '<svg width="'.concat(size, '" height="').concat(size, '" viewBox="-80 -80 160 160" style="flex:none"><circle r="60" fill="#F6DCCB" stroke="#B9805A" stroke-width="3"/>').concat(hair, '<g transform="translate(0 6) scale(2.1)">').concat(face(mood), "</g></svg>") };
}
function bodySvg(C, s) {
  const skin = "#F6DCCB", st = "#B9805A", P = patient("sad", C.girl), full = s.exam.length >= C.examLimit, pain = s.pain;
  let o = '<svg viewBox="0 0 400 640" width="380" height="608" role="img" aria-label="Осмотр пациента">\n    <path d="M122 205 L66 466" stroke="'.concat(st, '" stroke-width="40" stroke-linecap="round"/><path d="M122 205 L66 466" stroke="').concat(skin, '" stroke-width="34" stroke-linecap="round"/>\n    <path d="M278 205 L334 466" stroke="').concat(st, '" stroke-width="40" stroke-linecap="round"/><path d="M278 205 L334 466" stroke="').concat(skin, '" stroke-width="34" stroke-linecap="round"/>\n    <rect x="146" y="500" width="48" height="132" rx="22" fill="#3E5C8A"/><rect x="206" y="500" width="48" height="132" rx="22" fill="#3E5C8A"/>\n    <rect x="110" y="172" width="180" height="350" rx="58" fill="').concat(skin, '" stroke="').concat(st, '" stroke-width="3"/>\n    <path d="M112 486 h176 v20 a24 24 0 0 1 -24 24 h-128 a24 24 0 0 1 -24 -24z" fill="#3E5C8A"/><circle cx="200" cy="430" r="4" fill="').concat(st, '" opacity=".7"/>\n    <g transform="translate(200 92) scale(1.13)"><g class="').concat(pain ? "shake" : "", '"><circle r="60" fill="').concat(skin, '" stroke="').concat(st, '" stroke-width="3"/>').concat(P.hair, '<g transform="translate(0 6) scale(2.1)">').concat(face(pain ? "pain" : "sad"), "</g></g></g>");
  Object.entries(ZONES).filter(([z]) => C.exam[z]).forEach(([z, [name, x, y, r, lx, ly, an]]) => {
    const d = s.exam.includes(z), cls = d ? shown(s) ? C.exam[z][1] ? "k" : "n" : "dn" : full ? "off" : "";
    o += '<circle class="cx-z '.concat(cls, '" data-z="').concat(z, '" cx="').concat(x, '" cy="').concat(y, '" r="').concat(r, '"><title>').concat(name, '</title></circle><text class="cx-zl" x="').concat(lx, '" y="').concat(ly, '" text-anchor="').concat(an, '">').concat(name, "</text>");
  });
  if (pain) {
    const [, x, y, r] = ZONES[pain.z];
    const bx = Math.min(x + r + 6, 300), by = y - r - 8, w = pain.txt.length * 13 + 28;
    o += '<g class="ouch"><path d="M'.concat(bx, " ").concat(by, ' l-10 14 l22 -8z" fill="#fff"/><rect x="').concat(bx - 6, '" y="').concat(by - 38, '" width="').concat(w, '" height="34" rx="12" fill="#fff" stroke="#E4572E" stroke-width="3"/>\n      <text x="').concat(bx - 6 + w / 2, '" y="').concat(by - 15, '" text-anchor="middle" style="font:800 19px var(--f-body);fill:#E4572E">').concat(pain.txt, "</text></g>");
  }
  return o + "</svg>";
}
function drawTeams() {
  const L = secIdx(), all = BASE.map((_, i) => i);
  if (home) {
    $("total").textContent = all.reduce((a, i) => a + (shown(ST[i]) ? ST[i].pts : 0), 0);
    $("secs").innerHTML = "";
    $("teams").innerHTML = "";
    return;
  }
  $("total").textContent = L.reduce((a, i) => a + (shown(ST[i]) ? ST[i].pts : 0), 0);
  const S = SEC.find((x) => x[0] === sec);
  $("secs").innerHTML = '<button class="sec" id="goHome" type="button"><span>🏠</span><b>Выбор темы</b><small>'.concat(S[2], "</small></button>") + TOPICS.filter((t) => t[1] === sec).map(([id, , n]) => {
    const ix = BASE.map((b, i) => TOPOF[b.key] === id ? i : -1).filter((i) => i >= 0), d = ix.filter(cxDone).length;
    return '<button class="sec '.concat(id === tpc ? "on" : "", '" data-top="').concat(id, '" type="button"><span>').concat(S[1], "</span><b>").concat(n, "</b><small>").concat(d, " из ").concat(ix.length, "</small></button>");
  }).join("");
  $("goHome").onclick = () => {
    home = true;
    finished = false;
    revealed = false;
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  $("secs").querySelectorAll("[data-top]").forEach((b) => b.onclick = () => openTopic(b.dataset.top));
  $("teams").innerHTML = L.map((i, k) => {
    const C = CS[i], s = ST[i];
    return '<button class="team '.concat(i === cur ? "on" : "", '" style="--tc:').concat(CC[k], '" data-team="').concat(i, '" type="button">\n    <div class="em">').concat(k + 1, "</div><div><b>Случай ").concat(k + 1).concat(C.emer ? " ⚡" : "").concat(cxDone(i) ? '<span class="ok">✓</span>' : "", "</b><span>").concat(cxDone(i) ? "приём окончен" : s.hard == null ? "не начат" : "идёт приём").concat(s.hard ? " · 💀" : "", '</span></div>\n    <div class="sc">').concat(shown(s) ? s.pts : "?", "<small>из ").concat(cxMax(C, s), "</small></div></button>");
  }).join("");
  $("teams").querySelectorAll("[data-team]").forEach((b) => b.onclick = () => {
    cur = +b.dataset.team;
    finished = false;
    render();
  });
}
function openTopic(id) {
  var _a, _b;
  const tp = TOPICS.find((t) => t[0] === id);
  tpc = id;
  sec = tp[1];
  home = false;
  const L = secIdx();
  cur = (_b = (_a = L.find((i) => !cxDone(i))) != null ? _a : L[0]) != null ? _b : 0;
  finished = false;
  revealed = false;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function homeView() {
  if (window.CLASS) return CLASS.homeView();
  return '<div class="home"><h2>Выберите направление и тему</h2><p class="s">Каждая тема — свой набор случаев с оценкой, журналом и достижениями.</p><div class="dirs">'.concat(SEC.map(([id, em, n, d]) => {
    const tp = TOPICS.filter((t) => t[1] === id);
    return '<div class="dir '.concat(tp.length ? "" : "soon", '"><div class="dh"><span>').concat(em, "</span><div><h3>").concat(n, "</h3><small>").concat(d, "</small></div></div>").concat(tp.length ? tp.map(([tid, , tn, td]) => {
      const ix = BASE.map((b, i) => TOPOF[b.key] === tid ? i : -1).filter((i) => i >= 0), dn = ix.filter(cxDone).length;
      return '<button class="tp" data-top="'.concat(tid, '" type="button"><b>').concat(tn, "</b><small>").concat(td, '</small><em class="').concat(dn === ix.length ? "ok" : "", '">').concat(dn === ix.length ? "пройдено ✓" : dn ? "".concat(dn, " из ").concat(ix.length) : "".concat(ix.length, " ").concat(ix.length % 10 === 1 && ix.length !== 11 ? "случай" : [2, 3, 4].includes(ix.length % 10) && ![12, 13, 14].includes(ix.length) ? "случая" : "случаев"), "</em></button>");
    }).join("") : '<p class="s">Темы появятся позже — раздел готовится.</p>', "</div>");
  }).join(""), "</div></div>");
}
function cxRecord(C, s, t) {
  const ln = (x, c = "") => '<div class="ln '.concat(c, '">').concat(x, "</div>"), empty = '<div class="ln empty">пока пусто</div>';
  const happy = s.out && s.out.sev <= 1, V = shown(s), k = (c) => V ? c : "";
  let h = '<div class="cx-pat">'.concat(patient(happy ? "happy" : "sad", C.girl).svg, "<div><h3>").concat(C.name, "</h3><p>").concat(tname(t), " · ").concat(C.complaint, "</p></div></div>");
  h += C.emer ? monitor(C, s) : C.calm ? '<div class="calm">🕊 Плановый приём: время не ограничено</div>' : "";
  h += "<h4>Анамнез</h4>" + (s.asked.length ? s.asked.map((i) => ln(ansOf(C, s, i), k(C.ask[i][2] ? "k" : ""))).join("") : empty);
  h += "<h4>Осмотр</h4>" + (s.exam.length ? s.exam.map((z) => ln("".concat(ZONES[z][0], ": ").concat(s.ex[z]), k(C.exam[z][1] ? "k" : ""))).join("") : empty);
  h += "<h4>Обследования</h4>" + (s.tests.length ? s.tests.map((id) => ln("".concat(TESTS.find((x) => x[0] === id)[1], ": ").concat(txView(s, id)).concat(hasImg(id, s.tx[id]) ? ' <button class="imgb" data-img="'.concat(id, '" type="button">🖼 снимок</button>') : ""), k(C.tests[id][1] === 1 ? "k" : C.tests[id][1] < 0 ? "bad" : ""))).join("") : empty);
  if (s.evLog.length) h += "<h4>Решения по ходу</h4>" + s.evLog.map((e) => ln("".concat(e.title, ": ").concat(e.label), k(e.grade === "best" ? "k" : e.grade === "ok" ? "" : "bad"))).join("");
  h += "<h4>Диагноз</h4>" + (s.dxDone ? ln(C.dx.map((r, i) => r[1][s.dx[i]]).join(", "), "k") : empty);
  h += "<h4>Назначения</h4>" + (s.rx.length ? s.rx.map((i) => ln("• " + C.rx[i][0], k(s.rxDone && C.rx[i][1] < 0 ? "bad" : ""))).join("") : empty);
  if (s.fuLog.length) h += "<h4>Повторный визит</h4>" + s.fuLog.map((e) => ln("".concat(e.when, ": ").concat(e.label), k(e.grade === "best" ? "k" : e.grade === "ok" ? "" : "bad"))).join("");
  return h;
}
const RV_LAB = ["", "Тупой врач", "Слабый врач", "Средний врач", "Хороший врач", "Золотой врач"];
const RV_ICO = ["", "🤦", "😕", "😐", "👍", "🏅"];
const RV_Q = {
  5: ["Спасибо, доктор! Всё спросил, всё проверил, назначил ровно то, что нужно. Рекомендую всем знакомым.", "Врач — золото. Объяснил понятно, лечение помогло. Хочу, чтобы все врачи были такими."],
  4: ["Хороший врач, внимательный. Пара моментов могла быть лучше, но я {доволен}.", "Лечусь у него — стало лучше. Не всё идеально, но на врача не обижаюсь."],
  3: ["Врач нормальный: что-то заметил, что-то пропустил. Посмотрим, как дальше.", "Ни хорошо, ни плохо. Лечение назначил, но чувство, что можно было лучше."],
  2: ["Долго расспрашивал, а толку мало. Пришлось идти ко второму врачу.", "Что-то он не то назначил. Не {уверен}, что он понимает, что со мной."],
  1: ["Больше к нему ни ногой! Не то проверил, не то назначил — стало только хуже.", "Тупой врач. Я пришёл за помощью, а ушёл с осложнениями. Таких нельзя пускать к больным."]
};
function rate(C, s, o) {
  const mx = cxMax(C, s), ratio = mx ? Math.max(0, s.pts) / mx : 0;
  let st = o.sev >= 3 ? 1 : o.sev === 2 ? 2 : o.sev === 1 ? ratio >= 0.7 ? 4 : 3 : ratio >= 0.85 ? 5 : ratio >= 0.65 ? 4 : 3;
  if (ratio < 0.35) st = Math.min(st, 2);
  if (ratio < 0.15) st = 1;
  const g = (m, f) => C.girl ? f : m, pick = (a) => a[Math.floor(Math.random() * a.length)].replace(/\{доволен\}/g, g("доволен", "довольна")).replace(/\{уверен\}/g, g("уверен", "уверена"));
  let q = pick(RV_Q[st]);
  if (C.emer) {
    const late = o.I.some((i) => /долго|поздн|Затянули/i.test(i[1]));
    q += late ? " Ждали слишком долго." : st >= 4 ? " Помогли быстро." : "";
  }
  return { st, q, lab: RV_LAB[st], ico: RV_ICO[st] };
}
const stars = (n) => "★".repeat(n) + '<span class="off">' + "★".repeat(5 - n) + "</span>";
function revCard(C, s) {
  if (s.out && !s.rate) s.rate = rate(C, s, s.out);
  const r = s.rate;
  if (!r) return "";
  return '<div class="rvw r'.concat(r.st, '"><div class="rvh"><span class="ava">').concat(C.girl ? "👧" : "🧒", "</span><b>").concat(C.first, '</b><span class="stars">').concat(stars(r.st), '</span></div>\n  <div class="rvt">«').concat(r.q, '»</div><div class="rvl">').concat(r.ico, " ").concat(r.lab, "</div></div>");
}
function policeCard(C, s) {
  const o = s.out;
  if (!o || o.sev < 3) return "";
  const g = (m, f) => C.girl ? f : m;
  return '<div class="police"><div class="pl-h"><span class="siren">🚨</span> 🚓 Вызвали полицию</div>\n  <p>Родственники '.concat(C.first, " написали заявление: <b>«").concat(o.I[0][1], '»</b>. Приезжает наряд, забирают вашу карту приёма и спрашивают, почему назначено именно так.</p>\n  <p class="pl-s">').concat(g("Пациент", "Пациентка"), " ").concat(C.first, " · дело о ненадлежащем лечении — рассматривается</p></div>");
}
function endView(C, s) {
  const o = s.out, cls = ["good", "warn", "bad", "crit"][o.sev];
  let main;
  if (!o.I.length) main = "<h3>".concat(C.first, " ").concat(C.girl ? "поправляется" : "поправляется", "!</h3>").concat(C.end);
  else if (o.sev === 1) main = "<h3>".concat(C.first, " поправляется — но…</h3>").concat(o.I[0][2]);
  else main = "<h3>".concat(o.I[0][1], "</h3>").concat(o.I[0][2]);
  const tm = C.emer ? '<div class="tm">⏱ '.concat(C.B.clock.toLowerCase(), " до решения: ").concat(fmt(o.T)).concat(o.I.some((i) => /долго|поздн|Затянули/i.test(i[1])) ? "" : " — успели вовремя", "</div>") : "";
  const twin = (C.B.twinNote ? '<div class="tm">'.concat(C.B.twinNote, "</div>") : "") + (C.src ? '<div class="tm">📚 Случай составлен по опубликованному наблюдению: '.concat(C.src, ". Имя и детали изменены.</div>") : "");
  const hc = s.hard ? '<div class="tm">💀 Хардкор: баллы удвоены — '.concat(s.pts, " из ").concat(cxMax(C, s), ".</div>") : "";
  const rest = o.I.slice(1);
  const icon = (v) => v >= 3 ? "🔴" : v === 2 ? "🟠" : "🟡";
  return '<div class="cx-end '.concat(cls, '">').concat(main).concat(twin).concat(tm).concat(hc, "</div>") + policeCard(C, s) + revCard(C, s) + (s.newB && s.newB.length ? '<div class="newb">🏅 Новое достижение: <b>'.concat(s.newB.join(", "), "</b></div>") : "") + histBlock(C) + (rest.length ? '<div class="cx-more"><h4>Ещё последствия</h4>'.concat(rest.map((i) => "<div><b>".concat(icon(i[0]), " ").concat(i[1], ".</b>").concat(i[2], "</div>")).join(""), "</div>") : "") + review(C, s);
}
function review(C, s) {
  const mk = (c, t, w) => '<div class="'.concat(c, '">').concat(t).concat(w ? " <i>— ".concat(w, "</i>") : "", "</div>");
  let h = "";
  h += "<h4>Расспрос</h4>" + C.ask.map((q, i) => {
    const a = s.asked.includes(i);
    if (q[2]) return mk(a ? "g" : "m", (a ? "✓ " : "○ пропущен: ") + q[0], a && s.ans[i] != null ? "спросили поздно: пациент уже отвечал невнятно, лучше спрашивать об этом первым" : "");
    return a ? mk("y", "· лишний: " + q[0]) : "";
  }).join("");
  h += "<h4>Осмотр</h4>" + Object.entries(C.exam).map(([z, [t, k]]) => {
    const a = s.exam.includes(z);
    if (k) return mk(a ? "g" : "m", (a ? "✓ " : "○ пропущено: ") + ZONES[z][0] + ": " + (s.ex[z] || t.replace(/\{\w+\}/g, "…")));
    return a ? mk("y", "· без находки: " + ZONES[z][0]) : "";
  }).join("");
  h += "<h4>Обследования</h4>" + TESTS.filter((t) => C.tests[t[0]]).map(([id, name]) => {
    const [r, k, w] = C.tests[id], a = s.tests.includes(id);
    if (k === 1) return mk(a ? "g" : "m", (a ? "✓ " : "○ не назначено: ") + name, w);
    if (!a) return "";
    return mk(k < 0 ? "r" : "y", (k < 0 ? "✗ " : "· лишнее: ") + name, w);
  }).join("");
  if (s.evLog.length) h += "<h4>Решения по ходу</h4>" + s.evLog.map((e) => {
    const E = C.events.find((x) => x.id === e.id), best = E.opts.find((o) => o[1] === "best");
    return mk({ best: "g", ok: "y", bad: "r", danger: "r" }[e.grade], "".concat({ best: "✓", ok: "·", bad: "✗", danger: "⚠" }[e.grade], " ").concat(e.title, ": ").concat(e.label), e.grade === "best" ? e.why : e.why + " Лучше: " + best[0].toLowerCase() + ".");
  }).join("");
  h += "<h4>Диагноз</h4>" + C.dx.map(([lab, opts, ok], r) => mk(s.dx[r] === ok ? "g" : "r", "".concat(s.dx[r] === ok ? "✓" : "✗", " ").concat(lab, ": ").concat(opts[s.dx[r]]), s.dx[r] === ok ? "" : "верно: " + opts[ok])).join("");
  h += "<h4>Назначения</h4>" + C.rx.map((r, i) => {
    const a = s.rx.includes(i);
    if (r[1] === 1) return mk(a ? "g" : "m", (a ? "✓ " : "○ забыли: ") + r[0], r[2]);
    return a ? mk("r", "✗ " + r[0], r[2]) : "";
  }).join("");
  if ((C.follow || []).length) h += "<h4>Повторный визит</h4>" + (s.fuLog.length ? s.fuLog.map((e) => {
    const F = C.follow.find((x) => x.id === e.id), best = F.opts.find((o) => o[1] === "best");
    return mk({ best: "g", ok: "y", bad: "r", danger: "r" }[e.grade], "".concat({ best: "✓", ok: "·", bad: "✗", danger: "⚠" }[e.grade], " ").concat(e.when, ": ").concat(e.label), e.grade === "best" ? e.why : e.why + " Лучше: " + best[0].toLowerCase() + ".");
  }).join("") : mk("m", "○ визит не состоялся: для него не хватило главного назначения"));
  return '<details class="rv"'.concat(s.hard ? " open" : "", "><summary>📋 Разбор приёма</summary>").concat(h, "</details>");
}
function render() {
  save();
  drawTeams();
  {
    const bd = document.querySelector(".board");
    if (bd) bd.style.display = home ? "block" : "";
  }
  if (home) {
    $("cxRec").innerHTML = "";
    $("cxRec").style.display = "none";
    $("btnAns").style.visibility = "hidden";
    $("btnRef").style.display = "none";
    $("cxMain").innerHTML = homeView();
    $("cxMain").querySelectorAll("[data-top]").forEach((b) => b.onclick = () => openTopic(b.dataset.top));
    return;
  }
  $("cxRec").style.display = "";
  {
    const rb = $("btnRef");
    if (rb) rb.style.display = ST[cur] && ST[cur].hard === false ? "" : "none";
  }
  if (!secIdx().length) {
    const S = SEC.find((x) => x[0] === sec);
    $("cxRec").innerHTML = "";
    $("btnAns").style.visibility = "hidden";
    $("cxMain").innerHTML = '<div class="soon"><div class="em">'.concat(S[1], "</div><h2>").concat(S[2], "</h2><p>").concat(S[3], ' — раздел готовится.</p><p class="s">Случаи появятся здесь, когда их добавят.</p></div>');
    return;
  }
  $("btnAns").style.visibility = "";
  const t = cur, C = CS[t], s = ST[t], M = $("cxMain");
  $("cxRec").innerHTML = cxRecord(C, s, t);
  $("cxRec").querySelectorAll("[data-img]").forEach((b) => b.onclick = () => openImg(C, s, b.dataset.img));
  $("btnAns").textContent = revealed ? "✕ Скрыть ответы" : "👁 Правильный приём";
  const inFu = s.ph === 4 && s.fu >= 0 && !s.fuDone;
  const steps = '<div class="cx-steps">'.concat(PH.map(([e, n], i) => '<span class="'.concat(i === s.ph && !inFu ? "on" : i < s.ph || inFu ? "d" : "", '">').concat(e, " ").concat(n, "</span>")).join("")).concat((C.follow || []).length ? '<span class="'.concat(inFu ? "on" : s.fuDone ? "d" : "", '">🔁 Повторный визит</span>') : "", "</div>");
  if (finished) {
    M.innerHTML = finalBoard();
    bindFinal();
    return;
  }
  if (revealed) {
    M.innerHTML = steps + cxAnswers(C);
    return;
  }
  if (s.hard == null) {
    const only = window.CLASS && CLASS.modes && CLASS.modes.length === 1 ? CLASS.modes[0] : null;
    if (only) {
      E.startCase(C, s, only === "hard");
      render();
      return;
    }
    M.innerHTML = modeView(C, t);
    if (window.CLASS && CLASS.modes) M.querySelectorAll("[data-mode]").forEach((b) => {
      if (!CLASS.modes.includes(b.dataset.mode)) b.remove();
    });
    M.querySelectorAll("[data-mode]").forEach((b) => b.onclick = () => {
      E.startCase(C, s, b.dataset.mode === "hard");
      render();
    });
    return;
  }
  const V = shown(s), kc = (good, bad) => V ? good ? "k" : bad ? "bad" : "n" : "dn";
  const foot = (label, id, dis, extra = "") => '<div class="cx-foot">'.concat(extra, '<button class="btn primary" id="').concat(id, '" type="button"').concat(dis ? " disabled" : "", ">").concat(label, "</button></div>");
  const next = s.ph < 4 ? "Далее: ".concat(PH[s.ph + 1][0], " ").concat(PH[s.ph + 1][1], " →") : "";
  const em = (txt) => C.emer ? '<div class="cx-hint em">⚡ '.concat(txt, "</div>") : "";
  let h = steps;
  if (s.ph === 0) {
    const left = C.askLimit == null ? 99 : C.askLimit - s.asked.length;
    h += '<div class="cx-h"><b>Расспрос</b>'.concat(C.askLimit != null ? "<span>осталось вопросов: ".concat(left, "</span>") : "", "</div>").concat(C.askLimit != null ? '<div class="cx-hint">Можно задать не больше '.concat(C.askLimit, " вопросов. Выбирайте те, что помогут поставить диагноз.</div>") : "", "\n      ").concat(em("Экстренный случай: каждый вопрос — ".concat(TMIN.ask, " минуты, состояние ухудшается.").concat(C.late ? " Чем дольше приём, тем хуже пациент отвечает: самое важное спрашивайте первым." : "", " Можно перейти дальше раньше.")), '\n      <div class="cx-say">').concat(s.say || "Здравствуйте, доктор…", '</div><div class="cx-grid">').concat(C.ask.map((q, i) => {
      const d = s.asked.includes(i);
      return '<button class="cx-q '.concat(d ? kc(q[2]) : "", '" data-i="').concat(i, '" type="button"').concat(d || !left ? " disabled" : "", ">").concat(q[0]).concat(d ? "<small>".concat(s.ans[i] != null && !s.hard ? "⏱ " : "").concat(ansOf(C, s, i), "</small>") : "", "</button>");
    }).join(""), "</div>") + foot(next, "cxNext");
  } else if (s.ph === 1) {
    const left = C.examLimit - s.exam.length;
    h += '<div class="cx-h"><b>Осмотр</b>'.concat(C.examLimit != null ? "<span>осталось касаний: ".concat(left, "</span>") : "", '</div><div class="cx-hint">Коснитесь области на теле — посмотреть, послушать, пропальпировать. ').concat(C.examLimit != null ? "Касаний всего ".concat(C.examLimit, ".") : "", "</div>\n      ").concat(em("Каждое касание — ".concat(TMIN.exam, " минуты.")), '\n      <div class="cx-exam">').concat(bodySvg(C, s), '<div class="cx-find">').concat(s.exam.length ? s.exam.map((z) => '<div class="cx-q '.concat(kc(C.exam[z][1]), '">').concat(ZONES[z][0], "<small>").concat(s.ex[z], "</small></div>")).join("") : '<div class="cx-hint">Находки появятся здесь и в карте пациента.</div>', "</div></div>") + foot(next, "cxNext");
  } else if (s.ph === 2) {
    const rest = C.budget - spent(s);
    h += '<div class="cx-h"><b>Обследование</b>'.concat(C.budget != null ? "<span>бюджет: ".concat(rest, " 💰</span>") : "", '</div><div class="cx-hint">Назначайте только нужное: лишние исследования стоят денег, облучения или времени.</div>\n      ').concat(em("Пока ждёте результат, время идёт: под ценой указано, сколько минут."), "\n      ").concat(C.budget != null ? '<div class="cx-budget">💰<div><i style="width:'.concat(rest / C.budget * 100, '%"></i></div>').concat(rest, " / ").concat(C.budget, "</div>") : "", '\n      <div class="cx-grid">').concat(C.order.map((id) => {
      const [, name, cost, min] = TESTS.find((t2) => t2[0] === id), d = s.tests.includes(id), x = C.tests[id];
      return '<button class="cx-q has-cost '.concat(d ? kc(x[1] === 1, x[1] < 0) : "", '" data-t="').concat(id, '" type="button"').concat(d ? hasImg(id, s.tx[id]) ? "" : " disabled" : cost > rest ? " disabled" : "", ">").concat(name, '<span class="cost">').concat(d ? "" : (C.budget != null ? cost + " 💰" : "") + (C.emer ? "<em>⏱ ".concat(min, " мин</em>") : ""), "</span>").concat(d ? "<small>".concat(txView(s, id)).concat(hasImg(id, s.tx[id]) ? ' <span class="imgl">🖼 открыть снимок</span>' : "", "</small>") : "", "</button>");
    }).join(""), "</div>") + foot(next, "cxNext");
  } else if (s.ph === 3) {
    h += '<div class="cx-h"><b>Диагноз</b><span>'.concat(s.dxDone ? "поставлен" : "", '</span></div><div class="cx-hint">Соберите диагноз из частей по карте пациента слева.</div>');
    h += C.dx.map(([lab, opts, ok], r) => '<div class="cx-row"><b>'.concat(lab, '</b><div class="cx-chips">').concat(opts.map((o, j) => {
      const sel = s.dx[r] === j;
      const cls = s.dxDone ? V ? j === ok ? "ok" : sel ? "no" : "" : sel ? "dn" : "" : sel ? "sel" : "";
      return '<button class="cx-chip '.concat(cls, '" data-r="').concat(r, '" data-j="').concat(j, '" type="button"').concat(s.dxDone ? " disabled" : "", ">").concat(o, "</button>");
    }).join(""), "</div></div>")).join("");
    h += s.dxDone ? foot(next, "cxNext") : foot("📋 Поставить диагноз", "cxDx", C.dx.some((_, r) => s.dx[r] == null));
  } else if (s.ph === 4 && inFu) {
    h += fuView(C, s, fuList(C, s)[s.fu]);
  } else if (s.ph === 4) {
    h += '<div class="cx-h"><b>Лист назначений</b><span>выбрано: '.concat(s.rx.length, '</span></div><div class="cx-hint">Отметьте всё, что нужно назначить, и подпишите. От назначений зависит, что будет с пациентом дальше.</div>\n      <div class="cx-grid">').concat(C.rx.map((r, i) => {
      const sel = s.rx.includes(i);
      const cls = s.rxDone ? V ? r[1] === 1 ? sel ? "k" : "miss" : sel ? "bad" : "n" : sel ? "dn" : "" : sel ? "sel" : "";
      return '<button class="cx-q '.concat(cls, '" data-x="').concat(i, '" type="button"').concat(s.rxDone ? " disabled" : "", ">").concat(r[0]).concat(s.rxDone && V && (sel || r[1] === 1) ? "<small>".concat(r[2], "</small>") : "", "</button>");
    }).join(""), "</div>");
    h += s.rxDone ? fuList(C, s).length && !s.fuDone ? foot("🔁 Повторный визит →", "cxFu") : foot("Что было дальше →", "cxEnd") : foot("✍️ Подписать назначения", "cxRx", !s.rx.length);
  } else {
    const all = secIdx().every(cxDone);
    h += '<div class="cx-h"><b>Что было дальше</b><span>'.concat(tname(t), ": ").concat(s.pts, " баллов</span></div>") + endView(C, s) + foot(all ? "🏁 Общий итог" : "Следующий случай →", "cxGo", false, '<button class="btn" id="cxReplay" type="button">🔄 Этот случай заново (другой пациент)</button>');
  }
  if (s.ev) h += evView(C, s);
  M.innerHTML = h;
  bind(C, s);
}
// Кнопки случая. Что можно сделать и сколько это стоит баллов, решает движок (E.doAsk, E.doTest, …): он же пишет
// журнал приёма, по которому сервер пересчитывает баллы в занятии. Здесь — только показ: тосты, «+10», окна.
function bind(C, s) {
  const M = $("cxMain"), on = (id, f) => {
    const b = $(id);
    if (b) b.onclick = f;
  };
  const mid = () => [innerWidth / 2, innerHeight / 2];
  on("cxNext", () => {
    if (!E.nextPhase(C, s)) return;
    render();
  });
  on("evOk", () => {
    E.closeEv(C, s);
    render();
  });
  M.querySelectorAll("[data-ev]").forEach((b) => b.onclick = () => {
    if (s.ev && !s.fb) chooseEv(C, s, +b.dataset.ev);
  });
  on("cxGo", () => {
    const L = secIdx(), n = L.length, p0 = L.indexOf(cur), nx = [...Array(n).keys()].map((k) => L[(p0 + k + 1) % n]).find((i) => !cxDone(i));
    if (nx == null) finished = true;
    else cur = nx;
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  on("cxReplay", () => replay(cur));
  on("cxEnd", () => {
    const b = $("cxEnd");
    if (E.finish(C, s)) finishCase(C, s, b ? pt(b) : mid());
  });
  on("cxFu", () => {
    if (!E.startFu(C, s)) return;
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
  M.querySelectorAll("[data-fu]").forEach((b) => b.onclick = () => {
    const r = E.chooseFu(C, s, +b.dataset.fu);
    if (!r) return;
    showPts(r.pts, pt(b));
    render();
  });
  on("cxFuNext", () => {
    const b = $("cxFuNext"), p = b ? pt(b) : mid();
    const r = E.fuNext(C, s);
    if (!r) return;
    if (r.done) finishCase(C, s, p);
    else {
      render();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  });
  M.querySelectorAll("[data-i]").forEach((b) => b.onclick = () => {
    const i = +b.dataset.i;
    const p = pt(b);
    const r = E.doAsk(C, s, i);
    if (!r) return;
    if (r.moved) flyTime(TMIN.ask);
    if (r.key) showPts(r.pts, p);
    else if (!s.hard) say("Не помогло", "Для диагноза ответ ничего не дал.");
    render();
  });
  M.querySelectorAll("[data-z]").forEach((el) => el.onclick = () => {
    const z = el.dataset.z;
    const p = pt(el);
    const r = E.doExam(C, s, z);
    if (!r) return;
    if (r.moved) flyTime(TMIN.exam);
    say(ZONES[z][0], s.ex[z]);
    showPts(r.pts, p);
    if (isPain(s.ex[z])) {
      const tok = { z, txt: ["Ай!", "Ой, больно!", "Ай-ай!", "Ой!"][Math.floor(Math.random() * 4)] };
      s.pain = tok;
      setTimeout(() => {
        if (s.pain === tok) {
          s.pain = null;
          if (CS[cur] === C && s.ph === 1) render();
        }
      }, 1500);
    } else s.pain = null;
    render();
  });
  M.querySelectorAll("[data-t]").forEach((b) => b.onclick = () => {
    const id = b.dataset.t, T = TESTS.find((x2) => x2[0] === id);
    if (s.tests.includes(id)) {
      if (hasImg(id, s.tx[id])) openImg(C, s, id);
      return;
    }
    const p = pt(b);
    const r = E.doTest(C, s, id);
    if (!r) return;
    if (r.moved) flyTime(r.min);
    const x = C.tests[id];
    const pic = hasImg(id, s.tx[id]);
    if (!pic) say(T[1], s.tx[id] + (s.hard ? "" : ". " + x[2]));
    showPts(r.pts, p);
    render();
    if (pic) openImg(C, s, id);
  });
  M.querySelectorAll("[data-r]").forEach((b) => b.onclick = () => {
    if (s.dxDone) return;
    E.pickDx(C, s, +b.dataset.r, +b.dataset.j);
    render();
  });
  on("cxDx", () => {
    const p = pt($("cxDx"));
    const r = E.submitDx(C, s);
    if (!r) return;
    if (r.moved) flyTime(TMIN.dx);
    const { plus, minus } = r;
    showPts(plus, [p[0], p[1] - 60]);
    if (minus) setTimeout(() => showPts(minus, p), 300);
    if (s.hard) say("Диагноз записан", "Верен ли он — узнаете в конце.");
    else say(minus ? "Диагноз с ошибками" : "Диагноз верный!", minus ? "Правильные части подсвечены зелёным." : "Переходите к лечению.");
    render();
  });
  M.querySelectorAll("[data-x]").forEach((b) => b.onclick = () => {
    if (s.rxDone) return;
    E.toggleRx(C, s, +b.dataset.x);
    render();
  });
  on("cxRx", () => {
    const p = pt($("cxRx"));
    const r = E.signRx(C, s);
    if (!r) return;
    const { plus, minus, missed } = r;
    showPts(plus, [p[0], p[1] - 60]);
    if (minus) setTimeout(() => showPts(minus, p), 300);
    const nextBtn = fuList(C, s).length ? "Впереди повторный визит: нажмите «Повторный визит»." : "Нажмите «Что было дальше».";
    if (s.hard) say("Назначения подписаны", nextBtn);
    else say(minus || missed ? "Назначения проверены" : "Идеальный лист назначений!", (minus ? "Красным — ошибочные. " : "") + (missed ? "Пунктиром — забытые. " : "") + nextBtn);
    render();
  });
}
function cxAnswers(C) {
  return '<div class="cx-h"><b>Правильный приём · '.concat(C.name, '</b></div><div class="cx-ans">\n    <h4>Ключевые вопросы</h4>').concat(C.ask.filter((q) => q[2]).map((q) => "• ".concat(q[0], " — <i>").concat(q[1], "</i>")).join("<br>"), "\n    <h4>Ключевые находки</h4>").concat(Object.entries(C.exam).filter(([, z]) => z[1]).map(([k, z]) => "• ".concat(ZONES[k][0], ": ").concat(z[0].replace(/\{hr\}/g, "↑").replace(/\{bp\}/g, "↓"))).join("<br>"), "\n    <h4>Нужные обследования</h4>").concat(Object.entries(C.tests).filter(([, x]) => x[1] === 1).map(([id, x]) => "• ".concat(TESTS.find((q) => q[0] === id)[1], ": ").concat(x[0].replace(/\{hb\}/g, "↓").replace(/\{ht\}/g, "↓"))).join("<br>"), "\n    <h4>Диагноз</h4>").concat(C.dx.map((r) => r[1][r[2]]).join(", "), "\n    <h4>Назначения</h4>").concat(C.rx.filter((r) => r[1] === 1).map((r) => "• ".concat(r[0])).join("<br>"), "\n    ").concat((C.follow || []).length ? "<h4>Повторный визит</h4>".concat(C.follow.map((f) => "• ".concat(f.when, ": ").concat(f.opts.find((o) => o[1] === "best")[0])).join("<br>")) : "", "\n    ").concat(C.events.length ? "<h4>Решения по ходу</h4>".concat(C.events.map((e) => "• ".concat(e.title, ": ").concat(e.opts.find((o) => o[1] === "best")[0])).join("<br>")) : "", "\n    ").concat(C.emer ? "<h4>Время</h4>Экстренный случай: лишние вопросы и анализы стоят минут. Уложиться нужно в ".concat(fmt(C.B.limits[0]), " ").concat(C.B.clock.toLowerCase(), ".") : "", "</div>");
}
function modeView(C, t) {
  return '<div class="cx-h"><b>'.concat(tname(t), " · ").concat(C.name, "</b><span>").concat(C.emer ? "⚡ экстренный" : "", '</span></div>\n    <div class="cx-hint">').concat(C.complaint, '</div><div class="cx-hint">Выберите сложность приёма:</div>\n    <div class="mode"><button type="button" data-mode="norm"><b>🩺 Обычный</b>Подсказки сразу: полезный шаг светится зелёным, ошибка — красным, баллы видны.\n      <ul><li>для первого знакомства со случаем</li><li>объяснение после каждого анализа</li></ul></button>\n    <button type="button" class="hc" data-mode="hard"><b>💀 Хардкор</b>Как в настоящей больнице: никаких подсказок до конца приёма.\n      <ul><li>не видно, какие вопросы и анализы были нужны</li><li>диагноз и назначения не проверяются сразу</li><li>правду узнаёте из того, что стало с пациентом</li><li>баллы ×2</li></ul></button></div>');
}
function vData() {
  const D = secIdx().map((i) => [CS[i], ST[i]]).filter(([C, s]) => s.out);
  D.forEach(([C, s]) => {
    if (!s.rate) s.rate = rate(C, s, s.out);
  });
  if (!D.length) return null;
  const n = D.length, sev3 = D.filter(([C, s]) => s.out.sev >= 3).length, clean = D.filter(([C, s]) => !s.out.I.length).length;
  const dxAll = D.reduce((a, [C, s]) => a + C.dx.length, 0), dxOk = D.reduce((a, [C, s]) => a + C.dx.filter((r, i) => s.dx[i] === r[2]).length, 0);
  const avg = D.reduce((a, [C, s]) => a + s.rate.st, 0) / n, fin = Math.max(1, Math.min(5, Math.round(avg - 0.4 * sev3)));
  const V = {
    5: ["Золотой врач", "К такому записываются за месяц. Спрашивает, проверяет, не пропускает опасное."],
    4: ["Хороший врач", "Лечит грамотно, есть над чем поработать. Пациенты в основном довольны."],
    3: ["Средний врач", "Где-то попадает точно, где-то промахивается. Пациентам остаётся надеяться."],
    2: ["Слабый врач", "Слишком часто ошибается в диагнозе или назначениях. Пока лучше лечиться у других."],
    1: ["Тупой врач", "Пациенты уходят с осложнениями. Нужно перечитать разбор приёма и пройти заново."]
  }[fin];
  const best = D.slice().sort((a, b) => b[1].rate.st - a[1].rate.st || b[1].pts - a[1].pts)[0], worst = D.slice().sort((a, b) => a[1].rate.st - b[1].rate.st || a[1].pts - b[1].pts)[0];
  const cell = sev3 >= 3, court = sev3 === 0 ? ["⚖️ Суд: оправдан", "Ошибок с тяжёлыми последствиями нет. Врачу объявлена благодарность."] : sev3 === 1 ? ["⚖️ Суд: выговор и штраф", "Одно тяжёлое осложнение. Условно, но под наблюдением."] : sev3 === 2 ? ["⚖️ Суд: лишён лицензии", "Два тяжёлых исхода. Практиковать нельзя, ждёте апелляцию."] : ["🔒 Суд: тюрьма на " + Math.min(10, sev3 * 2) + " лет", "Слишком много пострадавших пациентов. Приговор вынесен."];
  return { D, n, sev3, clean, dxAll, dxOk, fin, V, best, worst, cell, court };
}
function repBoard() {
  const v = vData();
  if (!v) return "";
  const { D, n, sev3, clean, dxAll, dxOk, fin, V, best, worst, cell, court } = v;
  const prison = cell ? '<div class="prison"><svg viewBox="0 0 320 150" width="100%" role="img" aria-label="Тюремная камера"><rect width="320" height="150" fill="#14161c"/><rect x="40" y="18" width="240" height="110" fill="#0b0d12" stroke="#3a3f4c" stroke-width="4"/>'.concat([70, 100, 130, 160, 190, 220, 250].map((x) => '<rect x="'.concat(x - 3, '" y="18" width="6" height="110" fill="#8a909e"/>')).join(""), '<rect x="40" y="60" width="240" height="6" fill="#8a909e"/><text x="160" y="146" fill="#ffffff" font-size="14" text-anchor="middle" font-family="sans-serif">Камера № ').concat(sev3).concat(Math.floor(Math.random() * 9), '</text><circle cx="160" cy="95" r="16" fill="#d9a066"/><rect x="132" y="108" width="56" height="20" fill="#f08a3c"/></svg></div>') : "";
  return '<div class="court '.concat(cell ? "cr" : "", '"><div class="vt">Приговор</div><div class="vh">').concat(court[0], "</div><p>").concat(court[1], "</p>").concat(prison, '</div><div class="verdict r').concat(fin, '"><div class="vt">Репутация врача</div><div class="vh">').concat(RV_ICO[fin], " ").concat(V[0], '</div><div class="stars big">').concat(stars(fin), "</div>\n    <p>").concat(V[1], '</p>\n    <div class="vs"><div><b>').concat(clean, " из ").concat(n, "</b>без осложнений</div><div><b>").concat(dxOk, " из ").concat(dxAll, "</b>верных диагнозов</div><div><b>").concat(sev3, "</b>тяжёлых исходов</div></div>\n    ").concat(n > 1 && best !== worst ? '<p class="vb">Лучший приём: <b>'.concat(best[0].name, "</b> · Слабое место: <b>").concat(worst[0].name, "</b></p>") : "", "\n    <h4>Отзывы пациентов</h4>").concat(D.map(([C, s]) => revCard(C, s)).join(""), "</div>") + histBoard() + '<div class="cardbox"><h4>📤 Карточка результата</h4><input id="plName" class="nm" maxlength="40" placeholder="Ваше имя (для карточки)" value="'.concat((HIST.name || "").replace(/"/g, "&quot;"), '"><button class="btn primary" id="btnCard" type="button">Сделать картинку</button><div id="cardPrev"></div></div>');
}
function wrapText(x, t, mw) {
  const w = t.split(" "), L = [];
  let l = "";
  w.forEach((s) => {
    const q = l ? l + " " + s : s;
    if (x.measureText(q).width > mw && l) {
      L.push(l);
      l = s;
    } else l = q;
  });
  if (l) L.push(l);
  return L;
}
function cardCanvas(v, name) {
  const W = 1080, rows = v.D.length, H = 1260 + rows * 50 + (v.cell ? 190 : 0), c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const x = c.getContext("2d");
  if (!x) return null;
  const col = { 5: "#4ADE80", 4: "#9BE564", 3: "#F5B942", 2: "#FF8A5B", 1: "#FF6B6E" }[v.fin], gold = "#F5B942", mut = "#97A6BA", F = '"Golos Text",system-ui,sans-serif', FD = '"Unbounded","Golos Text",system-ui,sans-serif';
  x.fillStyle = "#0F1724";
  x.fillRect(0, 0, W, H);
  const g = x.createRadialGradient(W / 2, 0, 40, W / 2, 0, 760);
  g.addColorStop(0, col + "66");
  g.addColorStop(1, "#0F172400");
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  x.strokeStyle = col;
  x.lineWidth = 6;
  x.beginPath();
  x.roundRect ? x.roundRect(30, 30, W - 60, H - 60, 40) : x.rect(30, 30, W - 60, H - 60);
  x.stroke();
  x.textAlign = "center";
  const T = (t, y2, f, cl) => {
    x.font = f;
    x.fillStyle = cl;
    x.fillText(t, W / 2, y2);
  };
  let y = 120;
  T("🩺 ПРИЁМ ПАЦИЕНТА", y, "700 34px " + F, mut);
  y += 64;
  T(topName(), y, "700 54px " + FD, "#E7EEF8");
  if (name) {
    y += 74;
    T(name, y, "600 46px " + F, "#E7EEF8");
  }
  y += 170;
  T(RV_ICO[v.fin], y, "150px " + F, col);
  y += 110;
  T(v.V[0], y, "700 74px " + FD, col);
  y += 100;
  x.font = "96px " + F;
  const sw = x.measureText("★").width, tot = sw * 5 + 14 * 4, x0 = W / 2 - tot / 2 + sw / 2;
  x.textAlign = "center";
  for (let i = 0; i < 5; i++) {
    x.fillStyle = i < v.fin ? gold : "#3A4558";
    x.fillText("★", x0 + i * (sw + 14), y);
  }
  y += 100;
  T(v.court[0], y, "700 50px " + F, "#E7EEF8");
  x.font = "500 32px " + F;
  x.fillStyle = mut;
  wrapText(x, v.court[1], 820).forEach((l) => {
    y += 44;
    x.fillText(l, W / 2, y);
  });
  if (v.cell) {
    y += 36;
    x.fillStyle = "#0b0d12";
    x.fillRect(340, y, 400, 130);
    x.strokeStyle = "#3a3f4c";
    x.lineWidth = 6;
    x.strokeRect(340, y, 400, 130);
    x.fillStyle = "#8a909e";
    for (let i = 0; i < 7; i++) x.fillRect(370 + i * 50, y, 8, 130);
    x.fillRect(340, y + 50, 400, 8);
    x.fillStyle = "#d9a066";
    x.beginPath();
    x.arc(540, y + 85, 22, 0, 7);
    x.fill();
    x.fillStyle = "#f08a3c";
    x.fillRect(506, y + 100, 68, 30);
    y += 150;
  }
  y += 60;
  T("".concat(v.clean, " из ").concat(v.n, " без осложнений · ").concat(v.dxOk, " из ").concat(v.dxAll, " верных диагнозов · тяжёлых исходов: ").concat(v.sev3), y, "600 28px " + F, "#E7EEF8");
  y += 30;
  x.textAlign = "left";
  v.D.forEach(([C, s]) => {
    y += 50;
    x.font = "600 30px " + F;
    x.fillStyle = "#E7EEF8";
    x.fillText((TITLES[C.B.key] || C.name) + (s.hard ? " 💀" : ""), 90, y);
    x.textAlign = "right";
    x.fillStyle = gold;
    x.fillText(stz(s.rate.st), W - 90, y);
    x.textAlign = "left";
  });
  x.textAlign = "center";
  T((/* @__PURE__ */ new Date()).toLocaleDateString("ru-RU") + " · Клинические случаи", H - 70, "500 26px " + F, mut);
  return c;
}
function bindFinal() {
  const inp = $("plName");
  if (inp) inp.oninput = () => {
    HIST.name = inp.value.trim();
    saveH();
  };
  const b = $("btnCard");
  if (b) b.onclick = () => {
    const v = vData();
    if (!v) return;
    const c = cardCanvas(v, (HIST.name || "").trim());
    const box = $("cardPrev");
    if (!c) {
      box.innerHTML = '<p class="ref-n">Не удалось создать картинку в этом браузере. Сделайте скриншот экрана итогов.</p>';
      return;
    }
    const url = c.toDataURL("image/png");
    box.innerHTML = '<img class="cardimg" alt="Карточка результата" src="'.concat(url, '"><div class="cardbtn"><button class="btn primary" id="btnDl" type="button">⬇ Скачать</button>').concat(navigator.share ? '<button class="btn" id="btnShare" type="button">Поделиться</button>' : "", '</div><p class="ref-n">Если скачивание не работает, нажмите на картинку и удерживайте, чтобы сохранить.</p>');
    const dlb = $("btnDl");
    if (dlb) dlb.onclick = () => c.toBlob((bl) => __async(null, null, function* () {
      try {
        const dl = window.claude && window.claude.use ? yield window.claude.use("downloads") : null;
        if (dl) {
          yield dl.save({ filename: "priem-result.png", data: bl });
          return;
        }
      } catch (e) {
      }
      const a = document.createElement("a");
      a.href = url;
      a.download = "priem-result.png";
      document.body.appendChild(a);
      a.click();
      a.remove();
    }));
    const sh = $("btnShare");
    if (sh) sh.onclick = () => c.toBlob((bl) => {
      try {
        const f = new File([bl], "priem-result.png", { type: "image/png" });
        navigator.share(navigator.canShare && navigator.canShare({ files: [f] }) ? { files: [f], title: "Мой результат" } : { title: "Мой результат", text: v.V[0] + " · " + stz(v.fin) }).catch(() => {
        });
      } catch (e) {
      }
    });
  };
}
function finalBoard() {
  const L = secIdx(), max = L.reduce((a, i) => a + cxMax(CS[i], ST[i]), 0), tot = L.reduce((a, i) => a + ST[i].pts, 0), ic = ["🟢", "🟡", "🟠", "🔴"];
  return '<div class="final"><h2>🏆 Итоги приёма · '.concat(topName(), "</h2>").concat(L.map((i, k) => {
    const C = CS[i];
    return '<div class="row"><span class="pl" style="color:'.concat(CC[k], '">').concat(k + 1, "</span>").concat(C.name).concat(ST[i].hard ? " 💀" : "", '\n    <span style="color:var(--muted);font-size:15px">').concat(ST[i].out ? ic[ST[i].out.sev] + " " + (ST[i].out.I.length ? ST[i].out.I[0][1] : "поправляется") : "", "</span><b>").concat(ST[i].pts, '<span style="color:var(--muted);font-size:15px"> / ').concat(cxMax(C, ST[i]), "</span></b></div>");
  }).join(""), '\n    <div class="row" style="border:0"><span class="pl">★</span>Всего<b>').concat(tot, '<span style="color:var(--muted);font-size:15px"> / ').concat(max, "</span></b></div></div>") + repBoard();
}
function pt(el) {
  const r = el.getBoundingClientRect();
  return [r.left + r.width / 2, r.top + r.height / 2];
}
function fly(txt, [x, y], cls = "") {
  const f = document.createElement("div");
  f.className = "fly " + cls;
  f.textContent = txt;
  f.style.left = x + "px";
  f.style.top = y + "px";
  document.body.appendChild(f);
  setTimeout(() => f.remove(), 1200);
  return f;
}
/** «+10» / «−5» у кнопки; сами баллы движок уже добавил в s.pts (в хардкоре до конца приёма не показываются) */
function showPts(v, p) {
  if (!v) return;
  const s = ST[cur];
  if (!shown(s)) return;
  drawTeams();
  fly((v > 0 ? "+" : "") + v, p).style.color = v > 0 ? "var(--good)" : "var(--bad)";
}
let tt;
function say(a, b) {
  const T = $("toast");
  T.querySelector("b").textContent = a;
  T.querySelector("span").textContent = b;
  T.classList.add("show");
  clearTimeout(tt);
  tt = setTimeout(() => T.classList.remove("show"), 3400);
}
$("btnRef").onclick = openRef;
$("btnAch").onclick = openAch;
updAch();
$("btnAns").onclick = () => {
  revealed = !revealed;
  finished = false;
  render();
};
$("btnReset").onclick = () => {
  const b = $("btnReset");
  if (b.dataset.c) {
    delete b.dataset.c;
    b.textContent = "↺ Начать заново";
    reset();
  } else {
    b.dataset.c = 1;
    b.textContent = "Точно? Нажмите ещё раз";
    setTimeout(() => {
      if (b.dataset.c) {
        delete b.dataset.c;
        b.textContent = "↺ Начать заново";
      }
    }, 3e3);
  }
};
if (load()) render();
else reset();
// Разовая проверка: главный экран действительно виден. Если нет — отчёт с параметрами браузера (раз на версию игры в браузере)
setTimeout(() => {
  try {
    if (!home || window.CLASS) return;
    const M = $("cxMain"), h = M && M.querySelector("h2");
    const r = h ? h.getBoundingClientRect() : null;
    const at = r && r.width ? document.elementFromPoint(Math.min(innerWidth - 1, r.left + Math.min(r.width, 200) / 2), Math.max(0, Math.min(innerHeight - 1, r.top + r.height / 2))) : null;
    const ok = !!(r && r.width > 0 && r.height > 0 && r.top < innerHeight && at && (at === h || h.contains(at)));
    if (ok) return;
    const key = "priem-diag-" + SIG.length + "-" + SIG[0];
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch (e) {
    }
    const cs = (el) => {
      if (!el) return "нет";
      const c = getComputedStyle(el), b = el.getBoundingClientRect();
      return "".concat(el.tagName, "#").concat(el.id || "", ".").concat(el.className || "", " disp=").concat(c.display, " vis=").concat(c.visibility, " op=").concat(c.opacity, " pos=").concat(c.position, " color=").concat(c.color, " font=").concat(c.fontFamily.slice(0, 40), " rect=").concat([b.left, b.top, b.width, b.height].map(Math.round).join(","));
    };
    let fonts = "";
    try {
      fonts = document.fonts ? document.fonts.status + " " + [...document.fonts].map((f) => f.family + ":" + f.status).slice(0, 8).join(";") : "нет API";
    } catch (e) {
      fonts = "ошибка";
    }
    window.gameReport("главный экран не виден", ["экран " + innerWidth + "x" + innerHeight + " dpr " + devicePixelRatio + " scrollY " + scrollY + " высота страницы " + document.body.scrollHeight, "html cxMain " + (M ? M.innerHTML.length : -1) + " текст " + (M ? M.innerText.length : -1), "h2: " + cs(h), "точка: " + cs(at), "cxMain: " + cs(M), "board: " + cs(document.querySelector(".board")), "app: " + cs(document.querySelector(".app")), "body: " + cs(document.body), "шрифты: " + fonts].join("\n"));
  } catch (e) {
    window.gameReport("проверка экрана упала: " + e.message, e.stack);
  }
}, 2500);
