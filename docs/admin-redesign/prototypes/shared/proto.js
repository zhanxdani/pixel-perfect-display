/*
 * Shared helpers and content screens of the static prototypes. Each variant
 * draws its own navigation and start screen and calls these for the queue,
 * the list (table → cards), the edit form and the sections not drawn.
 * Query: ?theme=dark · ?role=moderator · ?shot=1 (hides the prototype bar).
 */
(function () {
  const A = window.ADMIN;
  const qs = new URLSearchParams(location.search);
  const state = {
    role: qs.get("role") === "moderator" ? "moderator" : "admin",
    theme: qs.get("theme") === "dark" ? "dark" : "light",
  };
  document.documentElement.dataset.theme = state.theme;
  if (qs.get("shot")) document.body.classList.add("shot");

  const esc = (s) =>
    String(s).replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );
  const icon = (name, cls = "") =>
    `<svg class="icon ${cls}" viewBox="0 0 24 24" aria-hidden="true">${window.ICONS[name] || ""}</svg>`;

  const allowed = (item) => state.role === "admin" || item.level === "moderator";
  const groups = () =>
    A.groups
      .map((g) => ({ ...g, items: g.items.filter(allowed) }))
      .filter((g) => g.items.length > 0);
  const countOf = (key) => (key ? A.counts[state.role][key] || 0 : 0);
  const groupCount = (g) => g.items.reduce((n, i) => n + countOf(i.count), 0);
  const totalCount = () => groups().reduce((n, g) => n + (g.id === "today" ? 0 : groupCount(g)), 0);
  const findItem = (path) => {
    const clean = path.split("?")[0];
    const hits = [];
    for (const g of groups())
      for (const i of g.items) {
        const to = i.to;
        if (clean === to || (to !== "/admin" && clean.startsWith(to + "/")))
          hits.push({ group: g, item: i });
      }
    return hits.sort((a, b) => b.item.to.length - a.item.to.length)[0] || null;
  };
  const route = () => decodeURIComponent(location.hash.slice(1)) || "/admin";
  const go = (path) => (location.hash = path);
  const href = (path) => `#${path}`;

  const header = ({ crumbs = [], title, count, lead, actions = "" }) => `
    <div class="page-head">
      <div>
        ${crumbs.length ? `<div class="crumbs">${crumbs.map((c) => (c.to ? `<a href="${href(c.to)}">${esc(c.title)}</a>` : `<span>${esc(c.title)}</span>`)).join(icon("chevron-right", "sm"))}</div>` : ""}
        <h1>${esc(title)}${count !== undefined ? ` <span class="num">${count}</span>` : ""}</h1>
        ${lead ? `<p class="lead">${esc(lead)}</p>` : ""}
      </div>
      ${actions ? `<div class="page-actions">${actions}</div>` : ""}
    </div>`;

  const crumbsFor = (path) => {
    const hit = findItem(path);
    if (!hit || hit.group.id === "today") return [];
    return [{ title: hit.group.title, to: `/group/${hit.group.id}` }];
  };

  const todayItems = () =>
    A.today.filter(
      (t) => (state.role === "admin" || t.level === "moderator") && countOf(t.count) > 0,
    );

  /* ---------------- Queue: «Туры на проверке» ---------------- */
  function queueScreen(path) {
    const edited = path.includes("edited");
    const rows = A.queue.filter((q) => q.edited === edited);
    const ageCls = (h) => (h >= 48 ? "age-hot" : h >= 24 ? "age-warm" : "");
    return `
      ${header({
        crumbs: crumbsFor(path),
        title: "Туры на проверке",
        count: rows.length,
        actions: `<button class="btn btn-primary compact" data-review="${rows.find((r) => !r.claim)?.id || ""}">${icon("arrow-right", "sm")}Взять следующий</button>`,
      })}
      <div class="toolbar">
        <div class="chips" role="tablist">
          <a class="chip" role="tab" aria-pressed="${!edited}" href="${href("/admin/moderation")}">Новые <span class="count">${A.counts[state.role].pending_tours}</span></a>
          <a class="chip" role="tab" aria-pressed="${edited}" href="${href("/admin/moderation?edited")}">Изменены после публикации <span class="count quiet">${A.counts[state.role].edited_tours}</span></a>
        </div>
      </div>
      <div class="queue">
        ${rows
          .map(
            (q, n) => `
          <article class="card qitem">
            <span class="thumb ${["", "b", "c"][n % 3]}"></span>
            <div style="min-width:0">
              <a class="cell-main" href="#" data-review="${q.id}">${esc(q.title)}</a>
              <div class="meta"><span>${esc(q.org)}</span><span>${esc(q.region)}</span><span class="num">${esc(q.price)}</span><span class="${ageCls(q.age)}">${icon("clock", "sm")} ${esc(q.sent)}</span></div>
              ${q.checks.length || q.claim ? `<div class="flags">${q.claim ? `<span class="tag info">${icon("user", "sm")}Проверяет ${esc(q.claim)}</span>` : ""}${q.checks.map((c) => `<span class="tag warning">${esc(c)}</span>`).join("")}</div>` : ""}
            </div>
            <div class="q-actions">
              <button class="btn btn-outline compact" data-review="${q.id}">${q.edited ? "Что изменилось" : "Открыть"}</button>
            </div>
          </article>`,
          )
          .join("")}
      </div>
      <p class="hint" style="margin-top:12px">Ждут дольше 24 ч — жёлтым, дольше 48 ч — красным. «Взять следующий» пропускает туры, которые уже проверяет другой модератор.</p>`;
  }

  function openReview(id) {
    const q = A.queue.find((x) => x.id === id) || A.queue[0];
    const root = document.createElement("div");
    root.className = "overlay";
    root.innerHTML = `
      <div class="sheet-scrim" data-close></div>
      <aside class="sheet" role="dialog" aria-label="${esc(q.title)}">
        <div class="sheet-head">
          <button class="btn btn-ghost btn-icon" data-close aria-label="Назад">${icon("arrow-left")}</button>
          <div style="min-width:0;flex:1"><div class="cell-sub">Туры на проверке · ${esc(q.org)}</div><b>${esc(q.title)}</b></div>
          <button class="btn btn-ghost btn-icon" aria-label="Ещё">${icon("ellipsis")}</button>
        </div>
        <div class="sheet-body">
          <div style="display:flex;gap:6px;flex-wrap:wrap"><span class="tag warning">На модерации</span><span class="tag muted">${esc(q.sent)}</span><span class="tag primary">ru · en · ky</span></div>
          <div class="gallery"><span class="thumb"></span><span class="thumb b"></span><span class="thumb c"></span></div>
          <h3 style="margin:16px 0 4px;font-size:15px">Что проверить</h3>
          <ul class="checklist">
            ${(q.checks.length ? q.checks : ["Всё заполнено"]).map((c) => `<li>${q.checks.length ? icon("triangle-alert") : icon("circle-check", "ok")}<span>${esc(c)}</span></li>`).join("")}
            <li>${icon("circle-check", "ok")}<span>Цена ${esc(q.price)}, валюта указана</span></li>
            <li>${icon("circle-check", "ok")}<span>Программа по дням: 3 дня</span></li>
          </ul>
          <h3 style="margin:16px 0 4px;font-size:15px">Описание</h3>
          <p class="muted" style="margin:0;font-size:14px">Подъём на перевал с инструктором, ночёвка в юрте, снаряжение входит в стоимость. Сбор у ЦУМа в 7:00…</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px">
            <button class="btn btn-outline compact">${icon("pencil", "sm")}Править</button>
            <button class="btn btn-outline compact">${icon("flame", "sm")}Топ-выбор</button>
            <button class="btn btn-outline compact">${icon("external-link", "sm")}Как на сайте</button>
          </div>
        </div>
        <div class="sheet-foot">
          <button class="btn btn-danger" data-toast="Тур отклонён: организатор получит причины">${icon("x", "sm")}Отклонить</button>
          <button class="btn btn-primary" data-toast="Тур опубликован · открыт следующий">${icon("check", "sm")}Опубликовать</button>
        </div>
      </aside>`;
    document.body.append(root);
    root.addEventListener("click", (e) => {
      const t = e.target.closest("[data-close],[data-toast]");
      if (!t) return;
      if (t.dataset.toast) toast(t.dataset.toast);
      root.remove();
    });
  }

  /* ---------------- List: «Пользователи» (table → cards) ---------------- */
  function usersScreen(path) {
    const status = { active: ["Активен", "success"], blocked: ["Заблокирован", "destructive"] };
    return `
      ${header({ crumbs: crumbsFor(path), title: "Пользователи", count: "1 380" })}
      <div class="toolbar">
        <label class="search"><span class="sr-only">Имя или email</span>${icon("search")}<input class="field" type="search" placeholder="Имя или email"></label>
        <div class="chips">
          <button class="chip" aria-pressed="true">Все</button>
          <button class="chip" aria-pressed="false">Организаторы</button>
          <button class="chip" aria-pressed="false">Сотрудники</button>
          <button class="chip" aria-pressed="false">С жалобами <span class="count red">2</span></button>
          <button class="chip" aria-pressed="false">Заблокированы</button>
        </div>
      </div>
      <div class="card dlist-wrap">
        <table class="dlist">
          <thead><tr><th>Пользователь</th><th>Тип</th><th>Статус</th><th>Жалобы</th><th>Регистрация</th><th>Последний вход</th><th><span class="sr-only">Действия</span></th></tr></thead>
          <tbody>
            ${A.users
              .map(
                (u) => `
              <tr data-toast="Открыта карточка: ${esc(u.name)}">
                <td class="first"><div class="cell-main">${esc(u.name)} ${u.badge ? `<span class="tag primary">${esc(u.badge)}</span>` : ""}</div><div class="cell-sub">${esc(u.email)}${u.org ? ` · ${esc(u.org)}` : ""}</div></td>
                <td data-label="Тип">${esc(u.type)}</td>
                <td data-label="Статус"><span class="tag ${status[u.status][1]}">${status[u.status][0]}</span></td>
                <td data-label="Жалобы" class="num ${u.reports ? "" : "hide-phone"}">${u.reports ? `<span class="tag ${u.reports >= 3 ? "destructive" : "warning"}">${u.reports}</span>` : "—"}</td>
                <td data-label="Регистрация" class="num hide-phone">${esc(u.reg)}</td>
                <td data-label="Последний вход" class="num">${esc(u.last)}</td>
                <td class="actions"><button class="btn btn-ghost btn-icon compact" aria-label="Действия: ${esc(u.name)}" data-stop>${icon("ellipsis")}</button></td>
              </tr>`,
              )
              .join("")}
          </tbody>
        </table>
      </div>
      <div style="display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-top:12px" class="muted num">
        1–7 из 1 380
        <button class="btn btn-outline btn-icon compact" aria-label="Назад" disabled>${icon("chevron-left")}</button>
        <button class="btn btn-outline btn-icon compact" aria-label="Дальше">${icon("chevron-right")}</button>
      </div>`;
  }

  /* ---------------- List: «Все туры» ---------------- */
  function toursScreen(path) {
    return `
      ${header({ crumbs: crumbsFor(path), title: "Все туры", count: 218, actions: `<a class="btn btn-outline compact" href="#">${icon("external-link", "sm")}Каталог на сайте</a>` })}
      <div class="toolbar">
        <label class="search"><span class="sr-only">Название или организатор</span>${icon("search")}<input class="field" type="search" placeholder="Название или организатор"></label>
        <div class="chips">
          <button class="chip" aria-pressed="true">Все</button><button class="chip" aria-pressed="false">Опубликованы</button><button class="chip" aria-pressed="false">На модерации</button><button class="chip" aria-pressed="false">Скрыты</button><button class="chip" aria-pressed="false">Отклонены</button>
        </div>
      </div>
      <div class="card dlist-wrap">
        <table class="dlist">
          <thead><tr><th>Тур</th><th>Статус</th><th>Регион</th><th>Цена</th><th>Просмотры</th><th>Заявки</th><th><span class="sr-only">Действия</span></th></tr></thead>
          <tbody>
            ${A.tours
              .map((t, n) => {
                const [label, tone] = A.tourStatus[t.status];
                return `<tr><td class="first"><div style="display:flex;gap:10px;align-items:center"><span class="thumb ${["", "b", "c"][n % 3]}"></span><div><div class="cell-main">${esc(t.title)}</div><div class="cell-sub">${esc(t.org)}</div></div></div></td>
                <td data-label="Статус"><span class="tag ${tone}">${label}</span></td><td data-label="Регион">${esc(t.region)}</td><td data-label="Цена" class="num">${esc(t.price)}</td>
                <td data-label="Просмотры" class="num hide-phone">${t.views}</td><td data-label="Заявки" class="num">${t.bookings}</td>
                <td class="actions"><button class="btn btn-ghost btn-icon compact" aria-label="Действия">${icon("ellipsis")}</button></td></tr>`;
              })
              .join("")}
          </tbody>
        </table>
      </div>`;
  }

  /* ---------------- Form: «Справочники → Локация» ---------------- */
  function formScreen(path) {
    const l = A.location;
    return `
      ${header({
        crumbs: [
          ...crumbsFor(path),
          { title: "Справочники", to: "/admin/references" },
          { title: "Локации" },
        ],
        title: "Локация: Ала-Арча",
        lead: `В ${l.tours} турах. Координаты нужны для блока «Погода и сезон» на странице тура.`,
      })}
      <form class="card card-pad form-grid" style="max-width:720px" onsubmit="return false">
        <div class="form-row">
          <span class="label">Название</span>
          <div class="seg" role="tablist" aria-label="Язык">
            <button type="button" aria-pressed="true">Русский</button><button type="button" aria-pressed="false">English</button><button type="button" aria-pressed="false">Кыргызча</button>
          </div>
          <input class="field" value="${esc(l.name.ru)}" aria-label="Название по-русски">
          <span class="hint">English: ${esc(l.name.en)} · Кыргызча: ${esc(l.name.ky)}</span>
        </div>
        <div class="form-row">
          <label for="region">Регион</label>
          <select id="region" class="field"><option>${esc(l.region)}</option><option>Иссык-Кульская область</option><option>Нарынская область</option></select>
        </div>
        <div class="form-row">
          <span class="label">Координаты</span>
          <div class="two">
            <input class="field num" inputmode="decimal" value="${l.lat}" aria-label="Широта">
            <input class="field num" inputmode="decimal" value="${l.lon}" aria-label="Долгота">
          </div>
          <span class="hint">Можно вставить «42.56, 74.48» в любое поле — разделится само.</span>
          <label class="check"><input type="checkbox"> Без координат</label>
        </div>
        <div class="savebar">
          <a class="btn btn-outline" href="${href("/admin/references")}">Отмена</a>
          <button class="btn btn-primary" type="button" data-toast="Локация сохранена · запись в журнале">${icon("save", "sm")}Сохранить</button>
        </div>
      </form>`;
  }

  function placeholderScreen(path) {
    const hit = findItem(path);
    const title = hit ? hit.item.title : "Раздел";
    return `
      ${header({ crumbs: crumbsFor(path), title })}
      <div class="placeholder"><b>${esc(title)}</b> — содержимое раздела в прототипе не нарисовано. Адрес <code>${esc(path)}</code> остаётся прежним; на этапе 2 страница получает общий заголовок, кнопки, таблицу-карточки и пустые состояния из этого прототипа.</div>
      ${path === "/admin/references" ? `<p><a class="btn btn-outline" href="${href("/admin/references/loc")}">${icon("pencil", "sm")}Пример формы: локация «Ала-Арча»</a></p>` : ""}`;
  }

  /* A group's own page (/group/<id>): its sections with their counters. */
  function groupScreen(path) {
    const g = groups().find((x) => `/group/${x.id}` === path);
    if (!g) return placeholderScreen(path);
    return `
      ${header({ title: g.title, lead: g.hint })}
      <nav class="card" aria-label="${esc(g.title)}" style="overflow:hidden">
        ${g.items
          .map(
            (
              i,
              n,
            ) => `<a class="row-link" href="${href(i.to)}" style="${n ? "border-top:1px solid var(--border)" : ""}">
            <span class="row-ico">${icon(i.icon)}</span><span style="flex:1">${esc(i.title)}</span>
            ${countOf(i.count) ? `<span class="count">${countOf(i.count)}</span>` : ""}${icon("chevron-right", "sm muted")}</a>`,
          )
          .join("")}
      </nav>`;
  }

  function contentFor(path) {
    if (path.startsWith("/group/")) return groupScreen(path);
    const hit = findItem(path);
    const screen = path.startsWith("/admin/references/") ? "form" : hit?.item.screen;
    if (screen === "queue") return queueScreen(path);
    if (screen === "users") return usersScreen(path);
    if (screen === "tours") return toursScreen(path);
    if (screen === "form") return formScreen(path);
    return placeholderScreen(path);
  }

  function toast(text) {
    document.querySelectorAll(".toast").forEach((t) => t.remove());
    const t = document.createElement("div");
    t.className = "toast";
    t.textContent = text;
    document.body.append(t);
    setTimeout(() => t.remove(), 2200);
  }

  function protoBar(extra = "") {
    const bar = document.createElement("div");
    bar.className = "proto-bar";
    const set = (k, v) => {
      const p = new URLSearchParams(location.search);
      p.set(k, v);
      location.search = p.toString();
    };
    bar.innerHTML = `
      <button data-k="theme" data-v="light" aria-pressed="${state.theme === "light"}">Светлая</button>
      <button data-k="theme" data-v="dark" aria-pressed="${state.theme === "dark"}">Тёмная</button>
      <button data-k="role" data-v="admin" aria-pressed="${state.role === "admin"}">Админ</button>
      <button data-k="role" data-v="moderator" aria-pressed="${state.role === "moderator"}">Модератор</button>${extra}`;
    bar.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-k]");
      if (b) set(b.dataset.k, b.dataset.v);
    });
    document.body.append(bar);
  }

  /* Delegated clicks every variant shares. */
  document.addEventListener("click", (e) => {
    const r = e.target.closest("[data-review]");
    if (r) {
      e.preventDefault();
      openReview(r.dataset.review);
      return;
    }
    if (e.target.closest("[data-stop]")) {
      e.stopPropagation();
      toast("Меню: карточка, блокировка с причиной, роль модератора");
      return;
    }
    const tt = e.target.closest("[data-toast]");
    if (tt && !tt.closest(".sheet")) toast(tt.dataset.toast);
  });

  function start(render) {
    const run = () => {
      document.querySelectorAll(".overlay").forEach((o) => o.remove());
      render(route());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", run);
    run();
  }

  window.P = {
    A,
    state,
    esc,
    icon,
    groups,
    countOf,
    groupCount,
    totalCount,
    findItem,
    route,
    go,
    href,
    header,
    crumbsFor,
    todayItems,
    contentFor,
    openReview,
    toast,
    protoBar,
    start,
  };
})();
