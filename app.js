(() => {
  "use strict";

  const LIST_LIMIT = 80;
  const $ = (id) => document.getElementById(id);

  const state = {
    items: [],
    filtered: [],
    region: "",
    types: new Set(["노외", "노상", "부설"]),
    only24: false,
    onlyDis: false,
    q: "",
    me: null,          // L.LatLng of user
    activeId: null,
  };

  // ---------- map ----------
  const map = L.map("map", { zoomControl: false, preferCanvas: true }).setView([36.4, 127.9], 7);
  L.control.zoom({ position: "topright" }).addTo(map);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);

  const cluster = L.markerClusterGroup({
    chunkedLoading: true,
    showCoverageOnHover: false,
    maxClusterRadius: 55,
    disableClusteringAtZoom: 16,
  });
  map.addLayer(cluster);

  const pinIcon = L.divIcon({ className: "", html: '<div class="pin"><span>P</span></div>', iconSize: [26, 26], iconAnchor: [13, 26], popupAnchor: [0, -24] });
  const pinIconHl = L.divIcon({ className: "", html: '<div class="pin hl"><span>P</span></div>', iconSize: [26, 26], iconAnchor: [13, 26], popupAnchor: [0, -24] });
  let meMarker = null;

  // ---------- helpers ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const is24 = (o, c) => o && c && /^00:0[01]$/.test(o) && /^(23:59|24:00|00:00)$/.test(c);
  function hoursText(h) {
    const part = (o, c) => (!o && !c ? "정보 없음" : is24(o, c) ? "24시간" : `${o || "?"}~${c || "?"}`);
    const wk = part(h[0], h[1]), sat = part(h[2], h[3]), hol = part(h[4], h[5]);
    if (wk === sat && sat === hol) return wk;
    return `평일 ${wk} · 토 ${sat} · 휴일 ${hol}`;
  }
  const all24 = (p) => is24(p.h[0], p.h[1]) && is24(p.h[2], p.h[3]) && is24(p.h[4], p.h[5]);

  function distText(m) {
    if (m < 1000) return `${Math.round(m)}m`;
    return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)}km`;
  }

  let toastTimer;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2400);
  }

  function popupHtml(p) {
    const name = esc(p.n);
    const kakao = `https://map.kakao.com/link/to/${encodeURIComponent(p.n)},${p.lat},${p.lng}`;
    const naver = `https://map.naver.com/p/search/${encodeURIComponent(p.a || p.n)}`;
    const tel = p.p ? `<div class="row"><b>전화</b><a href="tel:${esc(p.p)}">${esc(p.p)}</a></div>` : "";
    const memo = p.m ? `<div class="row"><b>참고</b>${esc(p.m)}</div>` : "";
    return `<div class="pop">
      <h3>${name}</h3>
      <div class="row"><span class="tag free">무료</span> <span class="tag">${esc(p.t)}</span>${p.dis ? ' <span class="tag">장애인구역</span>' : ""}</div>
      <div class="row"><b>주소</b>${esc(p.a)}</div>
      <div class="row"><b>주차면</b>${p.s ? p.s.toLocaleString() + "면" : "정보 없음"}</div>
      <div class="row"><b>운영</b>${esc(hoursText(p.h))}</div>
      <div class="row"><b>요일</b>${esc(p.d || "정보 없음")}</div>
      ${tel}${memo}
      <div class="row"><b>관리</b>${esc(p.o)}</div>
      <div class="acts">
        <a href="${kakao}" target="_blank" rel="noopener">카카오 길찾기</a>
        <a class="alt" href="${naver}" target="_blank" rel="noopener">네이버 지도</a>
        <a class="ghost" href="#" data-copy="${esc(p.a)}">주소 복사</a>
      </div>
    </div>`;
  }

  // ---------- filtering ----------
  function applyFilters({ fit = false } = {}) {
    const q = state.q.trim().toLowerCase().replace(/\s+/g, " ");
    const terms = q ? q.split(" ") : [];
    state.filtered = state.items.filter((p) => {
      if (state.region && p.r !== state.region) return false;
      if (!state.types.has(p.t)) return false;
      if (state.only24 && !all24(p)) return false;
      if (state.onlyDis && !p.dis) return false;
      if (terms.length) {
        const hay = p._hay;
        for (const t of terms) if (!hay.includes(t)) return false;
      }
      return true;
    });
    cluster.clearLayers();
    cluster.addLayers(state.filtered.map((p) => p._m));

    if (fit && state.filtered.length) {
      const b = L.latLngBounds(state.filtered.map((p) => [p.lat, p.lng]));
      const mobile = window.matchMedia("(max-width: 760px)").matches;
      // 휴대폰: 결과가 보이도록 목록을 기본 크기(46%)로 되돌린 뒤 그만큼 비워 두고 맞춘다
      if (mobile) setSheet("");
      const sheet = mobile ? window.innerHeight * 0.46 : 0;
      map.fitBounds(b, { maxZoom: 15, paddingTopLeft: [20, 20], paddingBottomRight: [20, sheet + 20] });
    } else if (fit && !state.filtered.length) {
      toast("조건에 맞는 주차장이 없어요");
    }
    renderList();
  }

  // ---------- list ----------
  function renderList() {
    const bounds = map.getBounds();
    const origin = state.me && bounds.contains(state.me) ? state.me : map.getCenter();
    const inView = [];
    for (const p of state.filtered) {
      if (bounds.contains(p._ll)) inView.push(p);
    }
    for (const p of inView) p._d = origin.distanceTo(p._ll);
    inView.sort((a, b) => a._d - b._d);

    const fromMe = origin === state.me;
    $("listTitle").textContent = fromMe ? "내 위치에서 가까운 순" : "지도 중심에서 가까운 순";
    $("listCount").textContent = `화면 안 ${inView.length.toLocaleString()}곳`;

    const list = $("list");
    list.scrollTop = 0;
    if (!inView.length) {
      list.innerHTML = `<li class="empty">이 화면에는 무료 공영주차장이 없어요.<br/>지도를 축소하거나 옮겨 보세요.</li>`;
      return;
    }
    list.innerHTML = inView.slice(0, LIST_LIMIT).map((p) => `
      <li data-id="${esc(p.id)}" class="${p.id === state.activeId ? "active" : ""}">
        <span class="nm">${esc(p.n)}</span>
        <span class="dist">${distText(p._d)}</span>
        <span class="ad">${esc(p.a)}</span>
        <span class="tags"><span class="tag free">무료</span><span class="tag">${esc(p.t)}</span>${p.s ? `<span class="tag">${p.s}면</span>` : ""}${all24(p) ? '<span class="tag">24시간</span>' : ""}</span>
      </li>`).join("") +
      (inView.length > LIST_LIMIT ? `<li class="empty">가까운 ${LIST_LIMIT}곳만 보여요. 지도를 확대하면 더 정확해져요.</li>` : "");
  }

  let renderTimer;
  map.on("moveend", () => {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(renderList, 120);
  });

  const byId = new Map();
  function focus(p) {
    if (state.activeId && byId.get(state.activeId)) byId.get(state.activeId)._m.setIcon(pinIcon);
    state.activeId = p.id;
    p._m.setIcon(pinIconHl);
    cluster.zoomToShowLayer(p._m, () => p._m.openPopup());
    if (window.matchMedia("(max-width: 760px)").matches) setSheet("min");
  }

  $("list").addEventListener("click", (e) => {
    const li = e.target.closest("li[data-id]");
    if (!li) return;
    const p = byId.get(li.dataset.id);
    if (p) focus(p);
  });

  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-copy]");
    if (!a) return;
    e.preventDefault();
    navigator.clipboard?.writeText(a.dataset.copy).then(() => toast("주소를 복사했어요"), () => toast(a.dataset.copy));
  });

  // ---------- controls ----------
  let qTimer;
  $("q").addEventListener("input", (e) => {
    state.q = e.target.value;
    clearTimeout(qTimer);
    qTimer = setTimeout(() => applyFilters({ fit: state.q.trim().length >= 2 }), 300);
  });
  $("q").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { clearTimeout(qTimer); applyFilters({ fit: true }); e.target.blur(); }
  });
  $("region").addEventListener("change", (e) => { state.region = e.target.value; applyFilters({ fit: true }); });
  $("types").addEventListener("click", (e) => {
    const b = e.target.closest(".chip");
    if (!b) return;
    const t = b.dataset.type;
    if (state.types.has(t)) {
      if (state.types.size === 1) return toast("유형은 하나 이상 골라야 해요");
      state.types.delete(t);
    } else state.types.add(t);
    b.classList.toggle("on", state.types.has(t));
    applyFilters();
  });
  $("only24").addEventListener("change", (e) => { state.only24 = e.target.checked; applyFilters(); });
  $("onlyDis").addEventListener("change", (e) => { state.onlyDis = e.target.checked; applyFilters(); });

  function locate() {
    if (!navigator.geolocation) return toast("이 브라우저는 위치 기능을 지원하지 않아요");
    toast("내 위치를 찾는 중…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.me = L.latLng(pos.coords.latitude, pos.coords.longitude);
        if (!meMarker) {
          meMarker = L.marker(state.me, { icon: L.divIcon({ className: "", html: '<div class="me-dot"></div>', iconSize: [16, 16] }), zIndexOffset: 1000 }).addTo(map);
        } else meMarker.setLatLng(state.me);
        map.setView(state.me, 14);
      },
      (err) => toast(err.code === 1 ? "위치 권한이 거부되었어요" : "위치를 찾지 못했어요"),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
    );
  }
  $("locate").addEventListener("click", locate);

  // mobile bottom sheet
  const panel = $("panel");
  function setSheet(mode) {
    panel.classList.remove("min", "max");
    if (mode) panel.classList.add(mode);
    setTimeout(() => map.invalidateSize(), 260);
  }
  $("grab").addEventListener("click", () => {
    if (panel.classList.contains("min")) setSheet("");
    else if (panel.classList.contains("max")) setSheet("min");
    else setSheet("max");
  });
  $("q").addEventListener("focus", () => { if (window.matchMedia("(max-width: 760px)").matches) setSheet("max"); });

  // ---------- load ----------
  fetch("data/parking.json")
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(({ meta, items }) => {
      for (const p of items) {
        p._ll = L.latLng(p.lat, p.lng);
        p._hay = `${p.n} ${p.a} ${p.o}`.toLowerCase();
        p._m = L.marker(p._ll, { icon: pinIcon, title: p.n });
        p._m.bindPopup(() => popupHtml(p), { maxWidth: 300 });
        p._m.on("click", () => {
          if (state.activeId && byId.get(state.activeId)) byId.get(state.activeId)._m.setIcon(pinIcon);
          state.activeId = p.id; p._m.setIcon(pinIconHl);
        });
        byId.set(p.id, p);
      }
      state.items = items;
      $("total").textContent = items.length.toLocaleString();
      $("built").textContent = meta.built;

      const counts = {};
      for (const p of items) counts[p.r] = (counts[p.r] || 0) + 1;
      const sel = $("region");
      for (const [r, c] of Object.entries(counts).sort((a, b) => a[0].localeCompare(b[0], "ko"))) {
        const o = document.createElement("option");
        o.value = r; o.textContent = `${r} (${c.toLocaleString()})`;
        sel.appendChild(o);
      }
      applyFilters();
      $("loading").classList.add("hide");
    })
    .catch((err) => {
      $("loading").textContent = "데이터를 불러오지 못했어요. 로컬 서버로 열었는지 확인해 주세요. (" + err.message + ")";
    });
})();
