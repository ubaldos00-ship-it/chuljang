(function () {
  "use strict";

  var STORE_KEY = "tripEvidence.v1";
  var CUSTOM = "__custom";
  var FUEL_NAME = { gasoline: "보통휘발유", diesel: "자동차용경유" };
  var MAP_NAME = { naver: "네이버지도", kakao: "카카오맵" };
  // 오피넷 평균판매가격 조회 (일간, 출발일 하루). 조회 화면의 POST 양식을 그대로 보낸다.
  var OPINET = {
    national: "https://www.opinet.co.kr/user/dopospdrg/dopOsPdrgSelect.do",
    regional: "https://www.opinet.co.kr/user/dopospdrg/dopOsPdrgAreaSelect.do",
    fuelCd: { gasoline: "B027", diesel: "D047" },
    sidoCd: { "서울": "01", "부산": "10", "대구": "14", "인천": "15", "전남광주": "20", "대전": "17", "울산": "18", "경기": "02",
      "강원": "03", "충북": "04", "충남": "05", "전북": "06", "경북": "08", "경남": "09", "제주": "11", "세종": "19", "광주": "16", "전남": "07" }
  };
  var IS_MOBILE = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  function defaults() {
    return {
      date: "",
      officeId: "", office: { name: "", addr: "", lat: "", lng: "", geoAuto: false },
      destSido: "", destSigungu: "", destId: "", dest: { name: "", addr: "", lat: "", lng: "", geoAuto: false },
      fuel: "", scope: "national", region: "",
      map: "kakao", layout: "land",
      distOut: "", distBack: "", price: "", pending: false,
      sig: { outImg: null, outDist: null, backImg: null, backDist: null, oilImg: null, oilPrice: null },
      demo: { distOut: false, distBack: false, price: false, out: false, back: false, oil: false }
    };
  }

  var S = load();
  var imgs = { out: null, back: null, oil: null };
  var activeSlot = null;

  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var d = defaults(), o = JSON.parse(raw);
        Object.keys(d).forEach(function (k) { if (o[k] !== undefined) d[k] = o[k]; });
        // 캡처는 저장하지 않으므로 캡처 서명과 예시 표시는 비운다.
        d.sig.outImg = d.sig.backImg = d.sig.oilImg = null;
        d.demo.out = d.demo.back = d.demo.oil = false;
        return d;
      }
    } catch (e) { /* 저장값이 깨졌으면 새로 시작 */ }
    return defaults();
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* 저장 불가 환경 */ }
  }

  // ---------- 도우미 ----------
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : null; }
  function decimals(v) { var s = String(v); var i = s.indexOf("."); return i < 0 ? 0 : s.length - i - 1; }
  function withComma(v) {
    var s = String(v), parts = s.split(".");
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return parts.join(".");
  }
  function validCoord(lat, lng) {
    lat = num(lat); lng = num(lng);
    return lat !== null && lng !== null && lat >= 33 && lat <= 39 && lng >= 124 && lng <= 132;
  }
  function todayStr() {
    var d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function getOffice() {
    if (S.officeId === CUSTOM) {
      var o = S.office;
      return { name: o.name.trim(), addr: o.addr.trim(), lat: o.lat, lng: o.lng, custom: true, hasCoord: validCoord(o.lat, o.lng) };
    }
    var f = window.OFFICES.find(function (x) { return x.id === S.officeId; });
    if (!f) return null;
    return { name: f.name, addr: f.addr, lat: f.lat, lng: f.lng, custom: false, hasCoord: validCoord(f.lat, f.lng) };
  }
  function getDest() {
    if (S.destId === CUSTOM) {
      var d = S.dest;
      return { name: d.name.trim(), addr: d.addr.trim(), lat: d.lat, lng: d.lng, custom: true, hasCoord: validCoord(d.lat, d.lng) };
    }
    var p = window.PLACES.find(function (x) { return x.id === S.destId; });
    if (!p) return null;
    return { name: p.name, addr: p.addr, lat: p.lat, lng: p.lng, custom: false, hasCoord: validCoord(p.lat, p.lng) };
  }
  function placeOk(p) { return p && p.name && p.addr; }
  // 주소에 번지·건물번호(숫자)가 없으면 지역명만 입력한 것으로 본다.
  function regionOnly(p) { return p && p.custom && p.addr && !/\d/.test(p.addr); }

  function routeSig() {
    var o = getOffice() || {}, d = getDest() || {};
    return [o.name, o.addr, d.name, d.addr, S.map].join("|");
  }
  function fuelSig() {
    return [S.date, S.fuel, S.scope, S.scope === "regional" ? S.region : ""].join("|");
  }
  function curSig(key) { return key.indexOf("oil") === 0 ? fuelSig() : routeSig(); }
  function mark(key) { S.sig[key] = curSig(key); }
  function isStale(slot) {
    var keys = slot === "oil" ? ["oilImg", "oilPrice"] : [slot + "Img", slot + "Dist"];
    return keys.some(function (k) { return S.sig[k] && S.sig[k] !== curSig(k); });
  }

  // ---------- 지도 링크 ----------
  function ends(dir) {
    var o = getOffice(), d = getDest();
    return dir === "out" ? { from: o, to: d } : { from: d, to: o };
  }
  function cleanName(s) { return String(s).replace(/[,\/]/g, " ").trim(); }

  function mapLink(dir) {
    var e = ends(dir), a = e.from, b = e.to;
    if (!placeOk(a) || !placeOk(b)) return { url: null, note: "출발지와 목적지를 먼저 정하세요." };
    var both = a.hasCoord && b.hasCoord;
    if (S.map === "kakao") {
      if (both) {
        return {
          url: "https://map.kakao.com/link/by/car/" + encodeURIComponent(cleanName(a.name)) + "," + a.lat + "," + a.lng + "/" +
               encodeURIComponent(cleanName(b.name)) + "," + b.lat + "," + b.lng,
          note: "카카오맵 자동차 길찾기에 두 지점이 지정된 화면을 엽니다."
        };
      }
      return { url: "https://map.kakao.com/", note: "좌표가 없는 장소가 있습니다. 카카오맵을 연 뒤 길찾기에서 출발지·목적지 복사 버튼으로 붙여넣어 검색하세요." };
    }
    // 네이버지도
    if (both && IS_MOBILE) {
      var app = encodeURIComponent(location.hostname || "trip-evidence");
      return {
        url: "nmap://route/car?slat=" + a.lat + "&slng=" + a.lng + "&sname=" + encodeURIComponent(a.name) +
             "&dlat=" + b.lat + "&dlng=" + b.lng + "&dname=" + encodeURIComponent(b.name) + "&appname=" + app,
        app: true,
        note: "네이버지도 앱의 자동차 길찾기를 엽니다. 앱이 없으면 열리지 않습니다."
      };
    }
    if (both) {
      return {
        url: "https://map.naver.com/p/directions/" + a.lng + "," + a.lat + "," + encodeURIComponent(cleanName(a.name)) + ",,/" +
             b.lng + "," + b.lat + "," + encodeURIComponent(cleanName(b.name)) + ",,/-/car",
        note: "네이버지도 PC 길찾기에 두 지점을 채워 엽니다. 출발지·도착지가 비어 있으면 복사 버튼으로 붙여넣어 검색하세요."
      };
    }
    return { url: "https://map.naver.com/p/directions/-/-/-/car", note: "좌표가 없는 장소가 있습니다. 네이버지도 길찾기 화면에서 출발지·목적지 복사 버튼으로 붙여넣어 검색하세요." };
  }

  function openRoute(dir) {
    var l = mapLink(dir);
    if (!l.url) { alert(l.note); return; }
    if (l.app) { location.href = l.url; return; }
    window.open(l.url, "_blank", "noopener");
  }

  function copyText(text, btn) {
    function done() {
      var t = btn.textContent; btn.textContent = "복사됨"; btn.disabled = true;
      setTimeout(function () { btn.textContent = t; btn.disabled = false; }, 1200);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else { fallbackCopy(text); done(); }
  }
  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); } catch (e) { /* 무시 */ }
    document.body.removeChild(ta);
  }

  // ---------- 선택 목록 ----------
  function fillSelect(sel, items, value) {
    sel.innerHTML = items.map(function (it) {
      return '<option value="' + esc(it.v) + '"' + (it.v === value ? " selected" : "") + ">" + esc(it.t) + "</option>";
    }).join("");
  }
  function labelWithDup(list, p) {
    var dup = list.filter(function (x) { return x.name === p.name; }).length > 1;
    return dup ? p.name + " — " + p.addr : p.name;
  }

  function buildOfficeSelect() {
    var items = [{ v: "", t: "사무실 선택" }].concat(window.OFFICES.map(function (o) {
      return { v: o.id, t: labelWithDup(window.OFFICES, o) };
    }), [{ v: CUSTOM, t: "목록에 없음 (직접 입력)" }]);
    fillSelect($("officeSel"), items, S.officeId);
  }
  function buildDestSelects() {
    var sidos = Object.keys(window.REGIONS);
    fillSelect($("destSido"), [{ v: "", t: "시·도 전체" }].concat(sidos.map(function (s) { return { v: s, t: s }; })), S.destSido);
    var sgg = S.destSido ? window.REGIONS[S.destSido] || [] : [];
    fillSelect($("destSigungu"), [{ v: "", t: "시·군·구 전체" }].concat(sgg.map(function (s) { return { v: s, t: s }; })), S.destSigungu);
    $("destSigungu").disabled = !S.destSido;
    var list = window.PLACES.filter(function (p) {
      return (!S.destSido || p.sido === S.destSido) && (!S.destSigungu || p.sigungu === S.destSigungu);
    });
    var items = [{ v: "", t: list.length ? "방문지 선택 (" + list.length + "곳)" : "이 범위에 등록 장소 없음" }]
      .concat(list.map(function (p) { return { v: p.id, t: labelWithDup(window.PLACES, p) }; }))
      .concat([{ v: CUSTOM, t: "목록에 없음 (직접 입력)" }]);
    if (S.destId && S.destId !== CUSTOM && !list.some(function (p) { return p.id === S.destId; })) S.destId = "";
    fillSelect($("destSel"), items, S.destId);
  }
  function buildRegionSelect() {
    fillSelect($("regionSido"), [{ v: "", t: "조회 지역 선택 (오피넷 시·도)" }].concat(window.OPINET_SIDO.map(function (s) { return { v: s, t: s }; })), S.region);
  }

  // ---------- 화면 반영 ----------
  function syncInputs() {
    $("date").value = S.date;
    $("officeName").value = S.office.name; $("officeAddr").value = S.office.addr;
    $("officeLat").value = S.office.lat; $("officeLng").value = S.office.lng;
    $("destName").value = S.dest.name; $("destAddr").value = S.dest.addr;
    $("destLat").value = S.dest.lat; $("destLng").value = S.dest.lng;
    document.querySelectorAll("input[name=fuel]").forEach(function (r) { r.checked = r.value === S.fuel; });
    document.querySelectorAll("input[name=scope]").forEach(function (r) { r.checked = r.value === S.scope; });
    document.querySelectorAll("input[name=map]").forEach(function (r) { r.checked = r.value === S.map; });
    $("distOut").value = S.distOut; $("distBack").value = S.distBack;
    $("price").value = S.price; $("pending").checked = S.pending;
    $("layout").value = S.layout || "land";
    buildOfficeSelect(); buildDestSelects(); buildRegionSelect();
  }

  function placeInfo(p, kind) {
    if (!p) return { html: "", warn: false };
    var parts = [];
    if (p.addr) parts.push("주소: " + esc(p.addr));
    parts.push(p.hasCoord ? "좌표: " + p.lat + ", " + p.lng : "좌표 없음 (지도에서 이름·주소로 검색)");
    var warn = false;
    if (p.custom && !p.addr) { parts.push("주소를 입력하세요."); warn = true; }
    if (regionOnly(p)) { parts.push("지역명만 입력되었습니다. 실제 " + kind + " 주소(도로명·건물번호)를 확인하세요."); warn = true; }
    if (p.custom && (p.lat !== "" || p.lng !== "") && !p.hasCoord) { parts.push("좌표 형식이 맞지 않아 사용하지 않습니다 (위도 33~39, 경도 124~132)."); warn = true; }
    return { html: parts.join("<br>"), warn: warn };
  }

  function totalKm() {
    var a = num(S.distOut), b = num(S.distBack);
    if (a === null || b === null) return null;
    var d = Math.max(1, decimals(S.distOut), decimals(S.distBack));
    return (a + b).toFixed(d);
  }

  function opinetCond() {
    var scope = S.scope === "regional" ? "지역 평균" + (S.region ? "(" + S.region + ")" : "(지역 미선택)") : "전국 평균";
    return (S.date || "출발일 미입력") + " · 일간 · " + (FUEL_NAME[S.fuel] || "유종 미선택") + " · " + scope;
  }

  function render() {
    var o = getOffice(), d = getDest();

    $("officeCustom").classList.toggle("hidden", S.officeId !== CUSTOM);
    $("destCustom").classList.toggle("hidden", S.destId !== CUSTOM);
    var oi = placeInfo(o, "사무실"), di = placeInfo(d, "방문지");
    $("officeInfo").innerHTML = oi.html; $("officeInfo").classList.toggle("warn", oi.warn);
    $("destInfo").innerHTML = di.html; $("destInfo").classList.toggle("warn", di.warn);
    $("regionBox").classList.toggle("hidden", S.scope !== "regional");

    var on = (o && o.name) || "출발지", dn = (d && d.name) || "목적지";
    $("outLabel").textContent = on + " → " + dn;
    $("backLabel").textContent = dn + " → " + on;
    $("outNote").textContent = mapLink("out").note;
    $("backNote").textContent = mapLink("back").note;

    var t = totalKm();
    $("totalKm").textContent = t === null ? "-" : t + " km";

    $("opinetCond").textContent = opinetCond();
    $("opinetDate").textContent = S.date || "출장 출발일";
    $("opinetTab").textContent = S.scope === "regional" ? "지역별 평균판매가격 (" + (S.region || "지역 미선택") + ")" : "제품별 평균판매가격 (전국)";
    var hint = "";
    if (S.date && S.date >= todayStr()) hint = "출발일이 오늘 이후입니다. 출발일의 일간 유가가 아직 없을 수 있습니다. 없으면 ‘확인 대기’를 선택하고, 공개 후 같은 날짜로 다시 조회해 첨부하세요.";
    $("pendingHint").textContent = hint;

    ["out", "back", "oil"].forEach(function (slot) {
      var zone = document.querySelector('.drop[data-slot="' + slot + '"]');
      var img = zone.querySelector("img");
      if (imgs[slot]) { img.src = imgs[slot]; img.classList.remove("hidden"); zone.classList.add("has"); }
      else { img.removeAttribute("src"); img.classList.add("hidden"); zone.classList.remove("has"); }
      $(slot + "Stale").classList.toggle("hidden", !isStale(slot));
    });

    renderChecklist(o, d, t);
    renderDoc(o, d, t);
    save();
  }

  function renderChecklist(o, d, t) {
    var L = [];
    function miss(s) { L.push(["miss", s]); }
    function warn(s) { L.push(["warn", s]); }
    if (!S.date) miss("출장 출발일");
    if (!placeOk(o)) miss("출발지 사무실 이름·주소");
    if (!placeOk(d)) miss("목적지 이름·주소");
    if (regionOnly(d)) warn("목적지가 지역명만 입력됨: 실제 방문지 주소 확인");
    if (regionOnly(o)) warn("출발지가 지역명만 입력됨: 실제 사무실 주소 확인");
    if (!S.fuel) miss("유종");
    if (S.scope === "regional" && !S.region) miss("지역 평균 조회 지역");
    if (!S.map) miss("지도 서비스");
    if (num(S.distOut) === null || num(S.distOut) <= 0) miss("가는 편 거리");
    if (num(S.distBack) === null || num(S.distBack) <= 0) miss("오는 편 거리");
    if (!imgs.out) miss("가는 편 경로 캡처");
    if (!imgs.back) miss("오는 편 경로 캡처");
    if (S.pending) {
      warn("출발일 유가 확인 대기: 공개 후 같은 날짜의 가격과 오피넷 캡처 첨부 필요");
    } else {
      if (num(S.price) === null || num(S.price) <= 0) miss("평균판매가격 (원/L)");
      if (!imgs.oil) miss("오피넷 캡처");
    }
    if (isStale("out")) warn("가는 편 경로 증빙 재확인 필요 (조건 변경)");
    if (isStale("back")) warn("오는 편 경로 증빙 재확인 필요 (조건 변경)");
    if (isStale("oil")) warn("유가 증빙 재확인 필요 (조건 변경)");
    if (anyDemo()) warn("시연용 예시 값이 들어 있음: 실제 조회값으로 바꾸세요");
    var ul = $("checklist");
    if (!L.length) { ul.innerHTML = '<li class="ok">필수 입력과 증빙이 모두 준비되었습니다.</li>'; return; }
    ul.innerHTML = L.map(function (x) {
      return '<li class="' + x[0] + '">' + (x[0] === "miss" ? "누락: " : "확인: ") + esc(x[1]) + "</li>";
    }).join("");
  }
  function missingCount() { return document.querySelectorAll("#checklist li.miss, #checklist li.warn").length; }
  function anyDemo() { return Object.keys(S.demo).some(function (k) { return S.demo[k]; }); }

  function demoTag(on) { return on ? '<span class="tag demo">시연용 예시</span>' : ""; }
  function staleTag(slot) { return isStale(slot) ? '<span class="tag warn">조건 변경 후 재확인 필요</span>' : ""; }
  function missTag(s) { return '<span class="tag miss">' + esc(s || "미입력") + "</span>"; }

  function renderDoc(o, d, t) {
    function placeCell(p) {
      if (!placeOk(p)) return missTag();
      return esc(p.name) + '<div class="addr">' + esc(p.addr) + "</div>";
    }
    function km(v, demo, slot) {
      return num(v) === null ? missTag() : esc(v) + " km" + demoTag(demo) + staleTag(slot);
    }
    var scopeText = S.scope === "regional" ? "지역 평균 (" + (S.region || "지역 미선택") + ")" : "전국 평균";
    var priceCell = S.pending
      ? '<span class="strong">출발일 유가 확인 대기</span>'
      : (num(S.price) === null ? missTag() : '<span class="strong">' + esc(withComma(S.price)) + " 원/L</span>" + demoTag(S.demo.price) + staleTag("oil"));
    var demoTotal = S.demo.distOut || S.demo.distBack;

    var rows = [
      ["출장 출발일", S.date ? esc(S.date) : missTag()],
      ["출발지", placeCell(o)],
      ["목적지", placeCell(d)],
      ["지도 서비스", S.map ? esc(MAP_NAME[S.map]) + " · 자동차 길찾기 추천 경로" : missTag()],
      ["가는 편 거리", km(S.distOut, S.demo.distOut, "out")],
      ["오는 편 거리", km(S.distBack, S.demo.distBack, "back")],
      ["왕복 합계", t === null ? missTag("거리 입력 필요") : '<span class="strong">' + t + " km</span>" + demoTag(demoTotal)],
      ["유종", S.fuel ? esc(FUEL_NAME[S.fuel]) : missTag()],
      ["유가 기준일", S.date ? esc(S.date) + " (일간)" : missTag()],
      ["평균 범위", esc(scopeText)],
      ["평균판매가격", priceCell]
    ];

    var land = S.layout !== "port";
    var on = (o && o.name) || "출발지", dn = (d && d.name) || "목적지";
    function fig(no, title, cap, slot, emptyText) {
      var body = imgs[slot]
        ? '<img src="' + imgs[slot] + '" alt="' + esc(title) + '">'
        : '<div class="empty">' + esc(emptyText) + "</div>";
      return '<section class="fig"><h2>' + no + " " + esc(title) + demoTag(S.demo[slot]) + staleTag(slot) + "</h2>" +
        '<div class="cap">' + esc(cap) + "</div>" + body + "</section>";
    }
    var oilEmpty = S.pending ? "출발일 유가 확인 대기: 오피넷 공개 후 " + (S.date || "출발일") + " 결과를 첨부" : "오피넷 캡처 미첨부";

    var table = '<table class="doc-table"><tbody>' +
      rows.map(function (r) { return "<tr><th>" + r[0] + "</th><td>" + r[1] + "</td></tr>"; }).join("") +
      "</tbody></table>";
    var figs =
      fig("①", "가는 편 경로", on + " → " + dn + (S.map ? " · " + MAP_NAME[S.map] : ""), "out", "가는 편 경로 캡처 미첨부") +
      fig("②", "오는 편 경로", dn + " → " + on + (S.map ? " · " + MAP_NAME[S.map] : ""), "back", "오는 편 경로 캡처 미첨부") +
      fig("③", "오피넷 평균판매가격", "오피넷 · " + opinetCond(), "oil", oilEmpty);
    var doc = $("doc");
    doc.className = "a4" + (land ? " land" : "");
    $("pageStyle").textContent = land ? "@page { size: A4 landscape; margin: 8mm; }" : "@page { size: A4; margin: 12mm; }";
    doc.innerHTML =
      '<h1 class="doc-title">근무지 외 출장 실비정산 근거자료</h1>' +
      (anyDemo() ? '<div class="doc-demo">시연용 예시 문서입니다. 거리·가격·캡처는 실제 조회값이 아닙니다.</div>' : "") +
      (land ? '<div class="land-grid"><div>' + table + "</div>" + figs + "</div>" : table + figs);
  }

  // ---------- 이미지 첨부 ----------
  function slotSigKey(slot) { return slot === "oil" ? "oilImg" : slot + "Img"; }
  function setImage(slot, file) {
    if (!file || !/^image\//.test(file.type)) { alert("이미지 파일만 첨부할 수 있습니다."); return; }
    var r = new FileReader();
    r.onload = function () {
      imgs[slot] = r.result;
      S.demo[slot] = false;
      mark(slotSigKey(slot));
      render();
    };
    r.readAsDataURL(file);
  }
  function imageFromClipboardData(dt) {
    if (!dt || !dt.items) return null;
    for (var i = 0; i < dt.items.length; i++) {
      if (dt.items[i].kind === "file" && /^image\//.test(dt.items[i].type)) return dt.items[i].getAsFile();
    }
    return null;
  }

  document.querySelectorAll(".drop").forEach(function (zone) {
    var slot = zone.dataset.slot;
    zone.addEventListener("focus", function () { activeSlot = slot; });
    zone.addEventListener("click", function () { zone.focus(); });
    zone.addEventListener("dragover", function (e) { e.preventDefault(); zone.classList.add("over"); });
    zone.addEventListener("dragleave", function () { zone.classList.remove("over"); });
    zone.addEventListener("drop", function (e) {
      e.preventDefault(); zone.classList.remove("over");
      var f = e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) setImage(slot, f);
    });
  });
  document.addEventListener("focusin", function (e) {
    if (!e.target.classList || !e.target.classList.contains("drop")) activeSlot = null;
  });
  document.addEventListener("paste", function (e) {
    if (!activeSlot) return;
    var f = imageFromClipboardData(e.clipboardData);
    if (f) { e.preventDefault(); setImage(activeSlot, f); }
    else alert("클립보드에 이미지가 없습니다. 지도·오피넷 화면을 캡처한 뒤 다시 붙여넣으세요.");
  });

  function pasteFromClipboard(slot) {
    if (!navigator.clipboard || !navigator.clipboard.read) {
      alert("이 브라우저는 버튼으로 클립보드를 읽을 수 없습니다. 첨부 칸을 누르고 Ctrl+V (Mac은 ⌘+V) 하세요.");
      return;
    }
    navigator.clipboard.read().then(function (items) {
      for (var i = 0; i < items.length; i++) {
        var type = items[i].types.find(function (t) { return /^image\//.test(t); });
        if (type) {
          return items[i].getType(type).then(function (blob) {
            setImage(slot, new File([blob], "clipboard", { type: blob.type }));
          });
        }
      }
      alert("클립보드에 이미지가 없습니다.");
    }).catch(function () {
      alert("클립보드 읽기가 허용되지 않았습니다. 첨부 칸을 누르고 Ctrl+V (Mac은 ⌘+V) 하세요.");
    });
  }

  // ---------- 좌표 자동 찾기 ----------
  var GEO = { kakao: null, kakaoFail: false, lastOsm: 0, seq: { office: 0, dest: 0 }, cands: { office: [], dest: [] } };

  function kakaoReady() {
    var key = (window.TRIP_CONFIG || {}).KAKAO_JS_KEY;
    if (!key) return Promise.resolve(false);
    if (GEO.kakao) return GEO.kakao;
    GEO.kakao = new Promise(function (res) {
      var s = document.createElement("script");
      s.src = "https://dapi.kakao.com/v2/maps/sdk.js?appkey=" + encodeURIComponent(key) + "&libraries=services&autoload=false";
      s.onload = function () { try { window.kakao.maps.load(function () { res(true); }); } catch (e) { res(false); } };
      s.onerror = function () { GEO.kakaoFail = true; res(false); };
      document.head.appendChild(s);
    });
    return GEO.kakao;
  }

  function kakaoSearch(name, addr) {
    return new Promise(function (res) {
      var sv = window.kakao.maps.services, out = [], left = 0;
      function done() { if (--left <= 0) res(out); }
      if (addr) {
        left++;
        new sv.Geocoder().addressSearch(addr, function (r, st) {
          if (st === sv.Status.OK) r.forEach(function (x) {
            var road = x.road_address;
            out.push({
              name: (road && road.building_name) || "", addr: (road && road.address_name) || x.address_name,
              lat: +x.y, lng: +x.x, exact: x.address_type === "ROAD_ADDR" || x.address_type === "REGION_ADDR", src: "카카오 주소"
            });
          });
          done();
        });
      }
      if (name || addr) {
        left++;
        new sv.Places().keywordSearch(name || addr, function (r, st) {
          if (st === sv.Status.OK) r.slice(0, 5).forEach(function (x) {
            out.push({ name: x.place_name, addr: x.road_address_name || x.address_name, lat: +x.y, lng: +x.x, exact: true, src: "카카오 장소" });
          });
          done();
        });
      }
      if (!left) res(out);
    });
  }

  function osmQuery(q) {
    // Nominatim 이용 정책: 초당 1회 이하
    var wait = Math.max(0, GEO.lastOsm + 1100 - Date.now());
    GEO.lastOsm = Date.now() + wait;
    return new Promise(function (r) { setTimeout(r, wait); }).then(function () {
      return fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=kr&accept-language=ko&limit=5&q=" + encodeURIComponent(q));
    }).then(function (r) { return r.ok ? r.json() : []; }).then(function (list) {
      return list.map(function (x) {
        var parts = String(x.display_name).split(",").map(function (t) { return t.trim(); })
          .filter(function (t) { return t && t !== "대한민국" && !/^\d{5}$/.test(t); });
        var exact = !!(x.address && x.address.house_number) || ["highway", "boundary", "place"].indexOf(x.category) < 0;
        return { name: x.name || "", addr: parts.reverse().join(" "), lat: +x.lat, lng: +x.lon, exact: exact, src: "OpenStreetMap", noAddr: true };
      });
    });
  }
  function osmSearch(name, addr) {
    var first = addr || name;
    return osmQuery(first).then(function (r) {
      if (r.length || !addr || !name) return r;
      return osmQuery(name);
    });
  }

  function geoEl(kind, s) { return $(kind + s); }
  function geoStatus(kind, html, cls) {
    var el = geoEl(kind, "GeoStatus");
    el.innerHTML = html; el.className = "geo-status" + (cls ? " " + cls : "");
  }
  function qualityText(c) { return c.exact ? "번지·장소 일치" : "대략 위치 (도로·지역 단위)"; }

  function applyGeo(kind, c) {
    var p = kind === "office" ? S.office : S.dest;
    p.lat = c.lat.toFixed(6); p.lng = c.lng.toFixed(6);
    if (!p.addr.trim() && c.addr && !c.noAddr) p.addr = c.addr;
    if (!p.name.trim() && c.name) p.name = c.name;
    p.geoAuto = true;
    syncInputs();
    var check = "https://map.kakao.com/link/map/" + encodeURIComponent(cleanName(p.name || c.name || "위치")) + "," + p.lat + "," + p.lng;
    geoStatus(kind, (GEO.kakaoFail ? "카카오 키를 쓸 수 없어 OpenStreetMap으로 찾음 (카카오 앱 도메인 등록 확인) · " : "") + "좌표 입력됨 · " + esc(c.src) + " · " + qualityText(c) +
      ' · <a href="' + check + '" target="_blank" rel="noopener">지도에서 위치 확인</a>', c.exact ? "ok" : "warn");
    render();
  }

  function geoFind(kind, auto) {
    var p = kind === "office" ? S.office : S.dest;
    var name = p.name.trim(), addr = p.addr.trim();
    if (!name && !addr) { if (!auto) geoStatus(kind, "이름이나 주소를 먼저 입력하세요.", "warn"); return; }
    if (auto && validCoord(p.lat, p.lng) && !p.geoAuto) { // 직접 넣은 좌표는 덮어쓰지 않는다
      geoStatus(kind, "직접 넣은 좌표가 있어 바꾸지 않았습니다. 새로 찾으려면 ‘좌표 찾기’를 누르세요.", "warn");
      return;
    }
    var my = ++GEO.seq[kind];
    geoStatus(kind, "좌표 찾는 중…");
    geoEl(kind, "GeoList").innerHTML = "";
    kakaoReady().then(function (k) {
      return (k ? kakaoSearch(name, addr) : osmSearch(name, addr)).then(function (r) { return { list: r, kakao: k }; });
    }).then(function (res) {
      if (my !== GEO.seq[kind]) return;
      var seen = {}, list = res.list.filter(function (c) {
        var key = c.lat.toFixed(4) + "," + c.lng.toFixed(4);
        var label = c.name + "|" + c.addr.replace(/^(충북|충남|경북|경남|전북|전남)\s/, "");
        if (seen[key] || seen[label] || !validCoord(c.lat, c.lng)) return false;
        seen[key] = 1; seen[label] = 1; return true;
      }).slice(0, 5);
      GEO.cands[kind] = list;
      if (!list.length) {
        if (p.geoAuto) { p.lat = ""; p.lng = ""; p.geoAuto = false; syncInputs(); render(); }
        geoStatus(kind, "좌표를 찾지 못했습니다. 지도에서 확인해 위도·경도를 직접 넣으세요.", "warn");
        return;
      }
      geoEl(kind, "GeoList").innerHTML = list.length > 1 || !list[0].exact ? list.map(function (c, i) {
        return '<button type="button" data-geopick="' + kind + ":" + i + '">' + esc(c.name ? c.name + " · " : "") + esc(c.addr) +
          '<span class="q ' + (c.exact ? "exact" : "approx") + '">[' + qualityText(c) + "]</span></button>";
      }).join("") : "";
      if (list[0].exact) applyGeo(kind, list[0]);
      else geoStatus(kind, "정확히 일치하는 결과가 없습니다. 후보를 고르거나 좌표를 직접 넣으세요.", "warn");
    }).catch(function () {
      if (my !== GEO.seq[kind]) return;
      geoStatus(kind, "좌표 검색에 실패했습니다. 인터넷 연결을 확인하거나 좌표를 직접 넣으세요.", "warn");
    });
  }

  ["office", "dest"].forEach(function (kind) {
    [kind + "Name", kind + "Addr"].forEach(function (id) {
      $(id).addEventListener("change", function () { geoFind(kind, true); });
    });
    [kind + "Lat", kind + "Lng"].forEach(function (id) {
      $(id).addEventListener("input", function () { (kind === "office" ? S.office : S.dest).geoAuto = false; save(); });
    });
  });

  // ---------- 화면 캡처 (화면 공유로 한 장 찍기) ----------
  function screenShot(slot) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      alert("이 브라우저는 화면 캡처를 지원하지 않습니다. 캡처 후 붙여넣기나 파일 선택을 쓰세요.");
      return;
    }
    var ctrl = window.CaptureController ? new window.CaptureController() : null;
    var opts = { video: { displaySurface: "browser" }, audio: false, selfBrowserSurface: "exclude" };
    if (ctrl) opts.controller = ctrl;
    navigator.mediaDevices.getDisplayMedia(opts).then(function (stream) {
      try { if (ctrl) ctrl.setFocusBehavior("no-focus-change"); } catch (e) { /* 지원 안 함 */ }
      var v = document.createElement("video");
      v.muted = true; v.srcObject = stream;
      return v.play().then(function () {
        return new Promise(function (r) { setTimeout(r, 500); });
      }).then(function () {
        var c = document.createElement("canvas");
        c.width = v.videoWidth; c.height = v.videoHeight;
        c.getContext("2d").drawImage(v, 0, 0);
        stream.getTracks().forEach(function (t) { t.stop(); });
        c.toBlob(function (b) { if (b) setImage(slot, new File([b], "screen.png", { type: "image/png" })); }, "image/png");
      });
    }).catch(function () { /* 사용자가 취소 */ });
  }

  // ---------- 입력 연결 ----------
  function bind(id, fn) { $(id).addEventListener("input", function (e) { fn(e.target.value); render(); }); }

  bind("date", function (v) { S.date = v; });
  $("officeSel").addEventListener("change", function (e) { S.officeId = e.target.value; render(); });
  bind("officeName", function (v) { S.office.name = v; });
  bind("officeAddr", function (v) { S.office.addr = v; });
  bind("officeLat", function (v) { S.office.lat = v; });
  bind("officeLng", function (v) { S.office.lng = v; });
  $("destSido").addEventListener("change", function (e) { S.destSido = e.target.value; S.destSigungu = ""; buildDestSelects(); render(); });
  $("destSigungu").addEventListener("change", function (e) { S.destSigungu = e.target.value; buildDestSelects(); render(); });
  $("destSel").addEventListener("change", function (e) { S.destId = e.target.value; render(); });
  bind("destName", function (v) { S.dest.name = v; });
  bind("destAddr", function (v) { S.dest.addr = v; });
  bind("destLat", function (v) { S.dest.lat = v; });
  bind("destLng", function (v) { S.dest.lng = v; });
  $("regionSido").addEventListener("change", function (e) { S.region = e.target.value; render(); });
  document.querySelectorAll("input[name=fuel]").forEach(function (r) { r.addEventListener("change", function () { S.fuel = r.value; render(); }); });
  document.querySelectorAll("input[name=scope]").forEach(function (r) { r.addEventListener("change", function () { S.scope = r.value; render(); }); });
  document.querySelectorAll("input[name=map]").forEach(function (r) { r.addEventListener("change", function () { S.map = r.value; render(); }); });
  bind("distOut", function (v) { S.distOut = v; S.demo.distOut = false; if (v) mark("outDist"); else S.sig.outDist = null; });
  bind("distBack", function (v) { S.distBack = v; S.demo.distBack = false; if (v) mark("backDist"); else S.sig.backDist = null; });
  bind("price", function (v) { S.price = v; S.demo.price = false; if (v) mark("oilPrice"); else S.sig.oilPrice = null; });
  $("layout").addEventListener("change", function (e) { S.layout = e.target.value; render(); });
  $("pending").addEventListener("change", function (e) { S.pending = e.target.checked; render(); });

  document.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    var ds = b.dataset;
    if (ds.open) openRoute(ds.open);
    else if (ds.copy) {
      var p = ds.copy.split("-"), en = ends(p[0]), pl = p[1] === "from" ? en.from : en.to;
      if (!placeOk(pl)) { alert("장소의 이름과 주소를 먼저 정하세요."); return; }
      copyText(pl.addr || pl.name, b);
    }
    else if (ds.paste) pasteFromClipboard(ds.paste);
    else if (ds.shot) screenShot(ds.shot);
    else if (ds.geo) geoFind(ds.geo, false);
    else if (ds.geopick) {
      var gp = ds.geopick.split(":"), cand = GEO.cands[gp[0]][+gp[1]];
      if (cand) applyGeo(gp[0], cand);
    }
    else if (ds.clear) { imgs[ds.clear] = null; S.demo[ds.clear] = false; S.sig[slotSigKey(ds.clear)] = null; render(); }
    else if (ds.ack) {
      var keys = ds.ack === "oil" ? ["oilImg", "oilPrice"] : [ds.ack + "Img", ds.ack + "Dist"];
      keys.forEach(function (k) { if (S.sig[k]) mark(k); });
      render();
    }
  });
  document.querySelectorAll("input[type=file][data-file]").forEach(function (inp) {
    inp.addEventListener("change", function () {
      if (inp.files[0]) setImage(inp.dataset.file, inp.files[0]);
      inp.value = "";
    });
  });

  function opinetFields() {
    var p = S.date.split("-"), y = p[0], m = p[1], d = p[2], cd = OPINET.fuelCd[S.fuel];
    var f = { TERM: "D", STA_Y: y, STA_M: m, STA_D: d, STA_Q: "1", STA_W: "1", END_Y: y, END_M: m, END_D: d, END_Q: "1", END_W: "1",
      sta_dt: "", end_dt: "", INIF_FLAG: "N", all_chk_cnt: "5", equal: "Y", UU_TOKEN: "", SS_TOKEN: "" };
    if (S.scope === "regional") {
      var sc = OPINET.sidoCd[S.region];
      f.chkgu = "N"; f.all_chk_area_cnt = "18"; f.viewType = "PROD"; f.chk_cnt = "4"; f.chk_area_cnt = "1"; f.SIGUN_CHK = "N";
      f.PROD_CHK = ""; f.serch_sido_cd = ""; f.serch_sigun_cd = ""; f.sido_nm = S.region; f.sigun_nm = "";
      f.searchType = "PROD"; f.OIL_CD_B034 = "Y"; f.OIL_CD_B027 = "Y"; f.OIL_CD_D047 = "Y"; f.OIL_CD_C004 = "Y";
      f.sltProdCd = cd; f["AREA_CD_" + sc] = "Y"; f.sido_cd = sc; f.sigun_cd = "";
    } else {
      f.chk_cnt = "1"; f["OIL_CD_" + cd] = "Y";
    }
    return f;
  }
  function openOpinet() {
    var miss = [];
    if (!S.date) miss.push("출장 출발일");
    if (!S.fuel) miss.push("유종");
    if (S.scope === "regional" && !OPINET.sidoCd[S.region]) miss.push("조회 지역");
    if (miss.length) {
      if (!confirm(miss.join(", ") + "이(가) 없어 조건을 채울 수 없습니다. 오피넷 조회 화면만 열까요?")) return;
      window.open(S.scope === "regional" ? "https://www.opinet.co.kr/user/dopospdrg/dopOsPdrgAreaView.do" : OPINET.national, "_blank", "noopener");
      return;
    }
    var form = document.createElement("form"), f = opinetFields();
    var win = "opinet_" + Date.now();
    window.open("about:blank", win);
    form.method = "POST"; form.target = win;
    form.action = S.scope === "regional" ? OPINET.regional : OPINET.national;
    Object.keys(f).forEach(function (k) {
      var i = document.createElement("input"); i.type = "hidden"; i.name = k; i.value = f[k]; form.appendChild(i);
    });
    document.body.appendChild(form); form.submit(); document.body.removeChild(form);
  }
  $("btnOpinet").addEventListener("click", openOpinet);
  $("btnPrint").addEventListener("click", function () {
    if (missingCount() && !confirm("누락되었거나 확인이 필요한 항목이 있습니다. 그래도 인쇄 창을 열까요?")) return;
    window.print();
  });
  $("btnReset").addEventListener("click", function () {
    if (!confirm("입력값과 캡처를 모두 지울까요?")) return;
    S = defaults(); imgs = { out: null, back: null, oil: null };
    try { localStorage.removeItem(STORE_KEY); } catch (e) { /* 무시 */ }
    syncInputs(); render();
  });

  // ---------- 시연용 예시 ----------
  function demoImage(lines, color) {
    var c = document.createElement("canvas");
    c.width = 1200; c.height = 760;
    var g = c.getContext("2d");
    g.fillStyle = "#f4f6f8"; g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = color; g.lineWidth = 10; g.beginPath();
    g.moveTo(160, 600); g.bezierCurveTo(420, 380, 700, 640, 1040, 180); g.stroke();
    g.fillStyle = color;
    g.beginPath(); g.arc(160, 600, 18, 0, 7); g.fill();
    g.beginPath(); g.arc(1040, 180, 18, 0, 7); g.fill();
    g.fillStyle = "rgba(179,38,30,.12)"; g.fillRect(0, 0, c.width, 120);
    g.fillStyle = "#b3261e"; g.font = "bold 44px sans-serif"; g.fillText("시연용 예시 캡처", 40, 78);
    g.fillStyle = "#1d2433"; g.font = "30px sans-serif";
    lines.forEach(function (t, i) { g.fillText(t, 40, 190 + i * 46); });
    return c.toDataURL("image/png");
  }
  $("btnDemo").addEventListener("click", function () {
    if ((S.date || imgs.out || imgs.back || imgs.oil) && !confirm("현재 입력을 시연용 예시로 바꿀까요?")) return;
    fillDemo();
  });
  function fillDemo() {
    S = defaults();
    S.date = "2026-12-03";
    S.officeId = "o-seoul-cityhall";
    S.destSido = "대전광역시"; S.destSigungu = "유성구"; S.destId = "p-dcc";
    S.fuel = "diesel"; S.scope = "national"; S.map = "kakao";
    S.distOut = "72.4"; S.distBack = "73.6"; S.price = "1825.19";
    S.demo = { distOut: true, distBack: true, price: true, out: true, back: true, oil: true };
    imgs.out = demoImage(["가는 편: 서울특별시청 → 대전컨벤션센터", "카카오맵 · 자동차 · 거리 72.4km (시연용 예시)"], "#1f5fbf");
    imgs.back = demoImage(["오는 편: 대전컨벤션센터 → 서울특별시청", "카카오맵 · 자동차 · 거리 73.6km (시연용 예시)"], "#1d7a3a");
    imgs.oil = demoImage(["오피넷 평균판매가격 · 2026-12-03 · 일간", "자동차용경유 · 전국 평균 · 1,825.19원/L (시연용 예시)"], "#8a5a00");
    ["outImg", "outDist", "backImg", "backDist", "oilImg", "oilPrice"].forEach(mark);
    syncInputs(); render();
  }

  syncInputs();
  render();
  // 주소 끝에 ?demo=1 을 붙이면 시연용 예시로 바로 연다.
  if (/[?&]demo=1\b/.test(location.search)) fillDemo();
})();
