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
      trip: "round", sameBack: false, priceDate: "", kmPerL: "", rounding: "floor1",
      distOut: "", distBack: "", price: "", pending: false, note: "", endDate: "", via: [], viaBack: false,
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
    return [o.name, o.addr, d.name, d.addr, S.map, viaKey(), S.viaBack ? 1 : 0].join("|");
  }
  function fuelSig() {
    return [S.date, S.fuel, S.scope, S.scope === "regional" ? S.region : ""].join("|");
  }
  function curSig(key) { return key.indexOf("oil") === 0 ? fuelSig() : routeSig(); }
  function mark(key) { S.sig[key] = curSig(key); }
  function isStale(slot) {
    if (slot === "back" && !isRound()) return false;
    var keys = slot === "oil" ? ["oilImg", "oilPrice"] : slot === "back" && S.sameBack ? ["backImg"] : [slot + "Img", slot + "Dist"];
    return keys.some(function (k) { return S.sig[k] && S.sig[k] !== curSig(k); });
  }

  // ---------- 지도 링크 ----------
  function ends(dir) {
    var o = getOffice(), d = getDest();
    return dir === "out" ? { from: o, to: d } : { from: d, to: o };
  }
  function cleanName(s) { return String(s).replace(/[,\/]/g, " ").trim(); }
  // ---------- 경유지 ----------
  var VIA_MAX = 4;
  function viaList() { return (S.via || []).filter(function (v) { return v.name || v.addr; }); }
  function viaKey() { return viaList().map(function (v) { return v.name + "/" + v.addr + "/" + v.lat + "/" + v.lng; }).join(";"); }
  // 방향별 경유지: 가는 편은 입력 순서, 오는 편은 ‘거꾸로 지남’을 고른 때만 역순
  function viasFor(dir) {
    var l = viaList();
    if (dir === "out") return l;
    return S.viaBack ? l.slice().reverse() : [];
  }
  function viaName(v, i) { return v.name || ("경유지" + (i + 1)); }
  function pathText(dir) {
    var o = getOffice(), d = getDest();
    var on = (o && o.name) || "출발지", dn = (d && d.name) || "목적지";
    var mid = viasFor(dir).map(function (v) { return v.name || v.addr; });
    return (dir === "out" ? [on].concat(mid, [dn]) : [dn].concat(mid, [on])).join(" → ");
  }

  function mapLink(dir) {
    var e = ends(dir), a = e.from, b = e.to, vs = viasFor(dir);
    if (!placeOk(a) || !placeOk(b)) return { url: null, note: "출발지와 목적지를 먼저 정하세요." };
    var noXY = vs.filter(function (v) { return !validCoord(v.lat, v.lng); });
    if (noXY.length) return { url: null, note: "좌표가 없는 경유지가 있습니다: " + noXY.map(function (v) { return v.name || v.addr; }).join(", ") + ". 경유지의 ‘찾기’나 ‘지도에서 선택’으로 위치를 정하세요." };
    var both = a.hasCoord && b.hasCoord;
    var viaTxt = vs.length ? " 경유지 " + vs.length + "곳 포함." : "";
    if (S.map === "kakao") {
      if (both) {
        return {
          url: "https://map.kakao.com/link/by/car/" + encodeURIComponent(cleanName(a.name)) + "," + a.lat + "," + a.lng + "/" +
               vs.map(function (v, i) { return encodeURIComponent(cleanName(viaName(v, i))) + "," + v.lat + "," + v.lng + "/"; }).join("") +
               encodeURIComponent(cleanName(b.name)) + "," + b.lat + "," + b.lng,
          note: "카카오맵 자동차 길찾기에 지점이 지정된 화면을 엽니다." + viaTxt
        };
      }
      return { url: "https://map.kakao.com/", note: "좌표가 없는 장소가 있습니다. 카카오맵을 연 뒤 길찾기에서 출발지·목적지 복사 버튼으로 붙여넣어 검색하세요." };
    }
    // 네이버지도
    if (both && IS_MOBILE) {
      var app = encodeURIComponent(location.hostname || "trip-evidence");
      return {
        url: "nmap://route/car?slat=" + a.lat + "&slng=" + a.lng + "&sname=" + encodeURIComponent(a.name) +
             "&dlat=" + b.lat + "&dlng=" + b.lng + "&dname=" + encodeURIComponent(b.name) +
             vs.map(function (v, i) { var n = i + 1; return "&v" + n + "lat=" + v.lat + "&v" + n + "lng=" + v.lng + "&v" + n + "name=" + encodeURIComponent(viaName(v, i)); }).join("") +
             "&appname=" + app,
        app: true,
        note: "네이버지도 앱의 자동차 길찾기를 엽니다. 앱이 없으면 열리지 않습니다."
      };
    }
    if (both) {
      return {
        url: "https://map.naver.com/p/directions/" + a.lng + "," + a.lat + "," + encodeURIComponent(cleanName(a.name)) + ",,/" +
             b.lng + "," + b.lat + "," + encodeURIComponent(cleanName(b.name)) + ",,/" +
             (vs.length ? vs.map(function (v, i) { return v.lng + "," + v.lat + "," + encodeURIComponent(cleanName(viaName(v, i))) + ",,"; }).join(":") : "-") + "/car",
        note: "네이버지도 PC 길찾기에 지점을 채워 엽니다." + viaTxt + " 출발지·도착지가 비어 있으면 복사 버튼으로 붙여넣어 검색하세요."
      };
    }
    return { url: "https://map.naver.com/p/directions/-/-/-/car", note: "좌표가 없는 장소가 있습니다. 네이버지도 길찾기 화면에서 출발지·목적지 복사 버튼으로 붙여넣어 검색하세요." };
  }

  // 지도·오피넷은 같은 이름의 ‘지도 창’ 하나에 연다. 화면 공유를 한 번만 연결하면 된다.
  var MAP_WIN = "tripMapWindow";
  function openMapWindow(url) {
    var sw = screen.availWidth || 1600, sh = screen.availHeight || 900;
    var w = Math.round(sw * 0.55), feat = "popup=yes,width=" + w + ",height=" + sh + ",left=" + (sw - w) + ",top=0";
    var win = window.open(url, MAP_WIN, feat);
    if (!win) alert("팝업이 막혔습니다. 주소창 오른쪽의 팝업 차단 아이콘에서 이 사이트의 팝업을 허용하세요.");
    else try { win.focus(); } catch (e) { /* 무시 */ }
    return win;
  }
  function openRoute(dir) {
    var l = mapLink(dir);
    if (!l.url) { alert(l.note); return; }
    if (l.app) { location.href = l.url; return; }
    openMapWindow(l.url);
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
    // 시·도, 시·군·구 거르기는 화면에서 뺐다. 저장된 거르기 값은 지운다.
    S.destSido = ""; S.destSigungu = "";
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
    $("distOut").value = S.distOut; $("distBack").value = backDist();
    $("sameBack").checked = S.sameBack;
    $("priceDate").value = S.priceDate; $("kmPerL").value = S.kmPerL; $("rounding").value = S.rounding;
    document.querySelectorAll("input[name=trip]").forEach(function (r) { r.checked = r.value === S.trip; });
    $("price").value = S.price; $("pending").checked = S.pending;
    $("layout").value = S.layout || "land";
    $("note").value = S.note || "";
    $("endDate").value = S.endDate || "";
    $("endDate").min = S.date || "";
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

  function isRound() { return S.trip !== "oneway"; }
  function backDist() { return S.sameBack ? S.distOut : S.distBack; }
  function totalKm() {
    var a = num(S.distOut), b = isRound() ? num(backDist()) : 0;
    if (a === null || b === null) return null;
    var d = Math.max(1, decimals(S.distOut), isRound() ? decimals(backDist()) : 0);
    return (a + b).toFixed(d);
  }
  function priceDateMismatch() { return !S.pending && !!S.date && !!S.priceDate && S.priceDate !== S.date; }
  // 연료비 = 적용거리(km) × 평균 유가(원/L) ÷ 기준 연비(km/L)
  var ROUND_NAME = { floor1: "원 미만 버림", round1: "원 미만 반올림", floor10: "10원 미만 버림" };
  function fuelCost(t) {
    var p = num(S.price), k = num(S.kmPerL);
    if (t === null || S.pending || p === null || p <= 0 || k === null || k <= 0) return null;
    var raw = Number(t) * p / k;
    var won = S.rounding === "round1" ? Math.round(raw + 1e-6)
      : S.rounding === "floor10" ? Math.floor((raw + 1e-6) / 10) * 10 : Math.floor(raw + 1e-6);
    return t + " km × " + withComma(S.price) + " 원/L ÷ " + S.kmPerL + " km/L = " + withComma(won) + "원 (" + (ROUND_NAME[S.rounding] || ROUND_NAME.floor1) + ")";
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

    $("outLabel").textContent = pathText("out");
    $("backLabel").textContent = pathText("back");
    renderVia();
    $("outNote").textContent = mapLink("out").note;
    $("backNote").textContent = mapLink("back").note;

    document.querySelector('.route[data-dir="back"]').classList.toggle("hidden", !isRound());
    if (!isRound()) $("viaBackBox").classList.add("hidden");
    $("distBack").disabled = S.sameBack;
    if (S.sameBack) $("distBack").value = S.distOut;

    var t = totalKm();
    $("totalKm").textContent = t === null ? "-" : t + " km (" + (isRound() ? "왕복" : "편도") + ")";
    $("priceDateHint").textContent = priceDateMismatch() ? "결과 기준일(" + S.priceDate + ")이 출장 출발일(" + S.date + ")과 다릅니다. 오피넷에서 다시 확인하세요." : "";
    $("costInfo").textContent = fuelCost(t) || (S.kmPerL ? "거리와 평균 유가를 입력하면 계산합니다." : "");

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
    function miss(s, id) { L.push(["miss", s, id]); }
    function warn(s, id) { L.push(["warn", s, id]); }
    if (!S.date) miss("출장 출발일", "date");
    if (S.date && S.endDate && S.endDate < S.date) warn("출장 도착일이 출발일보다 빠름", "endDate");
    if (!placeOk(o)) miss("출발지 사무실 이름·주소", "officeSel");
    if (!placeOk(d)) miss("목적지 이름·주소", "destSel");
    if (regionOnly(d)) warn("목적지가 지역명만 입력됨: 실제 방문지 주소 확인", "destAddr");
    if (regionOnly(o)) warn("출발지가 지역명만 입력됨: 실제 사무실 주소 확인", "officeAddr");
    if (!S.fuel) miss("유종", "fuelBox");
    if (S.scope === "regional" && !S.region) miss("지역 평균 조회 지역", "regionSido");
    if (!S.map) miss("지도 서비스", "mapBox");
    if (num(S.distOut) === null || num(S.distOut) <= 0) miss("가는 편 거리", "distOut");
    if (isRound() && !S.sameBack && (num(S.distBack) === null || num(S.distBack) <= 0)) miss("오는 편 거리", "distBack");
    if (!imgs.out) miss("가는 편 경로 캡처", "dropOut");
    if (isRound() && !S.sameBack && !imgs.back) miss("오는 편 경로 캡처", "dropBack");
    if (S.pending) {
      warn("출발일 유가 확인 대기: 공개 후 같은 날짜의 가격과 오피넷 캡처 첨부 필요", "pending");
    } else {
      if (!S.priceDate) miss("오피넷 결과의 기준일", "priceDate");
      if (priceDateMismatch()) warn("오피넷 결과 기준일이 출장 출발일과 다름", "priceDate");
      if (num(S.price) === null || num(S.price) <= 0) miss("평균판매가격 (원/L)", "price");
      if (!imgs.oil) miss("오피넷 캡처", "dropOil");
    }
    if (isStale("out")) warn("가는 편 경로 증빙 재확인 필요 (조건 변경)", "outStale");
    if (isStale("back")) warn("오는 편 경로 증빙 재확인 필요 (조건 변경)", "backStale");
    if (isStale("oil")) warn("유가 증빙 재확인 필요 (조건 변경)", "oilStale");
    if (anyDemo()) warn("시연용 예시 값이 들어 있음: 실제 조회값으로 바꾸세요");
    var ul = $("checklist");
    if (!L.length) { ul.innerHTML = '<li class="ok">필수 입력과 증빙이 모두 준비되었습니다.</li>'; return; }
    ul.innerHTML = L.map(function (x) {
      var text = (x[0] === "miss" ? "누락: " : "확인: ") + esc(x[1]);
      return '<li class="' + x[0] + '">' + (x[2] ? '<button type="button" class="goto" data-goto="' + x[2] + '">' + text + "</button>" : text) + "</li>";
    }).join("");
  }
  function goTo(id) {
    var el = $(id);
    if (!el) return;
    var target = /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) || el.tabIndex >= 0 ? el : el.querySelector("input, select, button");
    el.scrollIntoView({ block: "center" });
    if (target) target.focus({ preventScroll: true });
  }
  function missingCount() { return document.querySelectorAll("#checklist li.miss, #checklist li.warn").length; }
  function anyDemo() { return Object.keys(S.demo).some(function (k) { return S.demo[k]; }); }

  function demoTag(on) { return on ? '<span class="tag demo">시연용 예시</span>' : ""; }
  function staleTag(slot) { return isStale(slot) ? '<span class="tag warn">조건 변경 후 재확인 필요</span>' : ""; }
  function missTag(s) { return '<span class="tag miss">' + esc(s || "미입력") + "</span>"; }

  function renderDoc(o, d, t) {
    function placeCell(p) {
      if (!placeOk(p)) return missTag();
      // 이름과 주소를 한 줄에 쓴다
      return esc(p.name) + ' <span class="addr-in">' + esc(p.addr) + "</span>";
    }
    function km(v, demo, slot) {
      return num(v) === null ? missTag() : esc(v) + " km" + demoTag(demo) + staleTag(slot);
    }
    // 2일 이상 출장이면 출발일·도착일을 한 줄에 함께 쓴다
    function tripDateRow() {
      if (!S.date) return ["출장 출발일", missTag()];
      if (!S.endDate || S.endDate === S.date) return ["출장 출발일", esc(S.date)];
      var days = Math.round((new Date(S.endDate) - new Date(S.date)) / 86400000) + 1;
      var bad = days < 1 ? '<span class="tag warn">도착일이 출발일보다 빠름</span>' : "";
      return ["출장 출발일 / 도착일", esc(S.date) + " / " + esc(S.endDate) +
        (days >= 2 ? " (" + (days - 1) + "박 " + days + "일)" : "") + bad];
    }
    var scopeText = S.scope === "regional" ? "지역 평균 (" + (S.region || "지역 미선택") + ")" : "전국 평균";
    var priceCell = S.pending
      ? '<span class="strong">출발일 유가 확인 대기</span>'
      : (num(S.price) === null ? missTag() : '<span class="strong">' + esc(withComma(S.price)) + " 원/L</span>" + demoTag(S.demo.price) + staleTag("oil"));
    var demoTotal = S.demo.distOut || (isRound() && !S.sameBack && S.demo.distBack);
    var dateCell = S.date ? esc(S.date) + " (일간)" : missTag();
    if (priceDateMismatch()) dateCell += '<span class="tag warn">오피넷 기준일 ' + esc(S.priceDate) + " (출발일과 다름)</span>";

    var rows = [
      tripDateRow(),
      ["출발지", placeCell(o)],
      ["목적지", placeCell(d)],
      ["지도 서비스", S.map ? esc(MAP_NAME[S.map]) + " · 자동차 길찾기 추천 경로" : missTag()],
      ["가는 편 거리", km(S.distOut, S.demo.distOut, "out")],
      ["오는 편 거리", S.sameBack && num(S.distOut) !== null ? esc(S.distOut) + " km (가는 편 거리 적용)" + demoTag(S.demo.distOut) : km(backDist(), S.demo.distBack, "back")],
      ["정산 적용거리", t === null ? missTag("거리 입력 필요") : '<span class="strong">' + t + " km</span> (" + (isRound() ? "왕복" : "편도") + ")" + demoTag(demoTotal)],
      ["유종", S.fuel ? esc(FUEL_NAME[S.fuel]) : missTag()],
      ["유가 기준일", dateCell],
      ["평균 범위", esc(scopeText)],
      ["평균판매가격", priceCell]
    ];
    if (!isRound()) rows = rows.filter(function (r) { return r[0] !== "오는 편 거리"; });
    var cost = fuelCost(t);
    if (cost) {
      // 1쪽에 맞추려고 평균 범위를 유가 기준일 행에 합치고 연료비 행을 넣는다
      rows = rows.filter(function (r) { return r[0] !== "평균 범위"; });
      rows.forEach(function (r) { if (r[0] === "유가 기준일") { r[0] = "유가 기준일 · 범위"; r[1] += " · " + esc(scopeText); } });
      rows.push(["연료비 계산", esc(cost) + demoTag(demoTotal || S.demo.price)]);
    }
    var vl = viaList();
    if (vl.length) {
      // 출발지 → 경유지 → 목적지 순서. 경유지는 작은 글자로 쓴다
      rows.splice(2, 0, ["경유지", '<div class="via-cell">' + vl.map(function (v, i) {
        return "<div>" + (i + 1) + ") " + esc(v.name || v.addr) + (v.name && v.addr ? ' <span class="addr-in">' + esc(v.addr) + "</span>" : "") + "</div>";
      }).join("") + "</div>"]);
    }
    if ((S.note || "").trim()) rows.push(["비고", '<span class="note">' + esc(S.note.trim()) + "</span>"]);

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

    // 결과표에도 캡처와 같은 소제목·설명 줄을 붙여 옆 칸과 높이를 맞춘다
    var table = '<section class="fig sum"><h2>근거자료 결과</h2><div class="cap">출장 정보 · 적용거리 · 출발일 유가</div>' +
      '<table class="doc-table' + (rows.length + Math.max(0, vl.length - 1) >= 13 ? " dense" : "") + '"><tbody>' +
      rows.map(function (r) { return "<tr><th>" + r[0] + "</th><td>" + r[1] + "</td></tr>"; }).join("") +
      "</tbody></table></section>";
    var figs =
      fig("①", "가는 편 경로", pathText("out") + (S.map ? " · " + MAP_NAME[S.map] : ""), "out", "가는 편 경로 캡처 미첨부") +
      (isRound() && (!S.sameBack || imgs.back) ? fig("②", "오는 편 경로", pathText("back") + (S.map ? " · " + MAP_NAME[S.map] : ""), "back", "오는 편 경로 캡처 미첨부") : "") +
      fig(isRound() && (!S.sameBack || imgs.back) ? "③" : "②", "오피넷 평균판매가격", "오피넷 · " + opinetCond(), "oil", oilEmpty);
    var doc = $("doc");
    doc.className = "a4" + (land ? " land" : "");
    $("pageStyle").textContent = land ? "@page { size: A4 landscape; margin: 12mm 0 10mm; }" : "@page { size: A4; margin: 12mm; }";
    doc.innerHTML =
      '<h1 class="doc-title">근무지외출장 실비정산 근거자료</h1>' +
      (anyDemo() ? '<div class="doc-demo">시연용 예시 문서입니다. 거리·가격·캡처는 실제 조회값이 아닙니다.</div>' : "") +
      (land ? '<div class="land-grid">' + table + figs + "</div>" : table + figs);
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
      readCapture(slot, r.result);
    };
    r.readAsDataURL(file);
  }
  // ---------- 캡처 글자 읽기 (OCR) ----------
  // 첨부한 캡처에서 거리(km)·가격(원/L)을 읽어 칸을 채운다. 이미지는 브라우저 밖으로 나가지 않는다.
  // 처음 한 번 Tesseract.js 프로그램과 한국어 글자 자료를 jsDelivr 에서 내려받는다.
  var OCR = { worker: null, loading: null, chain: Promise.resolve(), seq: { out: 0, back: 0, oil: 0 } };
  function ocrWorker() {
    if (OCR.worker) return Promise.resolve(OCR.worker);
    if (OCR.loading) return OCR.loading;
    OCR.loading = new Promise(function (ok, fail) {
      if (window.Tesseract) return ok();
      var s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
      s.onload = ok; s.onerror = fail; document.head.appendChild(s);
    }).then(function () { return window.Tesseract.createWorker(["kor", "eng"]); })
      .then(function (w) { OCR.worker = w; return w; })
      .catch(function (e) { OCR.loading = null; throw e; });
    return OCR.loading;
  }
  function loadImg(src) {
    return new Promise(function (ok, fail) { var im = new Image(); im.onload = function () { ok(im); }; im.onerror = fail; im.src = src; });
  }
  // scale: 확대 배율 (작은 글자는 키워야 잘 읽힌다). bw: 흑백 경계값 (0이면 흑백 처리 안 함)
  function ocrCanvas(im, scale, bw) {
    var k = Math.max(1, Math.min(scale, Math.floor(4200 / im.naturalWidth) || 1));
    var c = document.createElement("canvas");
    c.width = im.naturalWidth * k; c.height = im.naturalHeight * k;
    var g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.drawImage(im, 0, 0, c.width, c.height);
    if (bw) {
      var d = g.getImageData(0, 0, c.width, c.height), px = d.data;
      for (var i = 0; i < px.length; i += 4) {
        var v = (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) < bw ? 0 : 255;
        px[i] = px[i + 1] = px[i + 2] = v;
      }
      g.putImageData(d, 0, 0);
    }
    c.scale = k;
    return c;
  }
  // 한 번에 한 장씩 읽는다 (모드 설정이 섞이지 않게)
  function ocrRun(canvas, psm) {
    var run = OCR.chain.then(function () { return ocrWorker(); }).then(function (w) {
      return w.setParameters({ tessedit_pageseg_mode: psm }).then(function () { return w.recognize(canvas); });
    });
    OCR.chain = run.catch(function () { /* 다음 작업은 계속 */ });
    return run;
  }
  // 지도 캡처: 여러 방식으로 차례로 읽고, 소요 시간 줄의 거리를 찾으면 멈춘다
  function ocrBox(slot) {
    var id = slot + "Ocr", el = $(id);
    if (!el) {
      el = document.createElement("div"); el.id = id; el.className = "geo-status ocr";
      var zone = document.querySelector('.drop[data-slot="' + slot + '"]');
      zone.parentNode.insertBefore(el, zone.nextSibling);
    }
    return el;
  }
  function ocrMsg(slot, html, cls) { var el = ocrBox(slot); el.innerHTML = html; el.className = "geo-status ocr" + (cls ? " " + cls : ""); }

  // ---------- 지도 캡처 거리 읽기 ----------
  // 방법: 캡처 전체를 두 번 읽어 맨 위 경로 요약 줄(예: 1시간 42분 | 148km)을 찾는다.
  //       그 줄만 잘라 크게 키워 다시 읽고, 읽은 값들의 다수결로 정한다.
  // 길 안내 줄(경부고속도로 129km →, 동서대로 5.1km 이동)은 구간 거리라 뺀다.
  var SEG_RE = /[가-힣)]+(로|길|IC|JC)\s*[0-9OoIl|aSBZ][0-9OoIl|aSBZ.,\s]*(k|ㄴ|ㅁ|-|>|$)|[가-힣]\)\s*[0-9OoIl|]|도로|대로|국도|순환|->|→|원활|서행|정체|이동|방면|회전|진입|진출|출구|합류|분기|택시비|통행료|연료비|주유비/;
  function fixDigits(t) {
    return t.replace(/[Oo]/g, "0").replace(/[Il|]/g, "1").replace(/a/g, "4").replace(/S/g, "5").replace(/B/g, "8").replace(/Z/g, "2");
  }
  // 한 줄에서 경로 거리(km)를 읽는다. 못 읽으면 null.
  function kmFromLine(t) {
    // 1) 소요 시간 뒤 첫 숫자 (카카오: 1시간 54분 144.7km, 소수점 놓친 144 7km 포함)
    if (/\d\s*(시간|분)/.test(t)) {
      var rest = t.replace(/^.*?\d+\s*시간\s*\d{1,2}\s*[분8B]?\s*/, "").replace(/^.*?\d+\s*분\s*/, "").replace(/^[|\s:;,]+/, "");
      var d = rest.match(/^(\d{1,4})\s*(?:[.,]\s*|\s)(\d)(?!\d)\s*(k\s*m)?/i) || rest.match(/^(\d{1,4})()\s*k\s*m/i);
      if (d) return parseFloat(d[1] + (d[2] ? "." + d[2] : ""));
    }
    // 2) km 바로 앞 숫자. 숫자와 닮은 글자는 고친다 (1a8km → 148)
    var re = /([0-9OoIl|aSBZ]{1,4})(?:\s*[.,]\s*([0-9])|\s([0-9]))?\s*k\s*m(?![a-z])/gi, m;
    while ((m = re.exec(t))) {
      if (!/\d/.test(m[1])) continue;
      var n = fixDigits(m[1]);
      if (!/^\d+$/.test(n)) continue;
      var v = parseFloat(n + ((m[2] || m[3]) ? "." + (m[2] || m[3]) : ""));
      if (v > 0 && v < 2000) return v;
    }
    return null;
  }
  // 한 번 읽은 결과에서 기준 줄을 고른다 (원래 이미지 좌표).
  // km 를 읽은 줄, 소요 시간 줄(1시간 16분), 네이버 경로 제목 줄(1 실시간 추천)이 기준이 된다.
  // 축척 막대·로고 줄(kakao 8km, NAVER 20km)은 뺀다.
  var BRAND_RE = /kakao|naver|nav\s*er|카카오|네이버/i;
  var TITLE_RE = /추천|우선|이용|최적|최단|무료/;
  var TIME_RE = /\d\s*시간|\d{1,2}\s*분/;
  function summaryLines(data, k) {
    return (data.lines || []).map(function (l) {
      return { t: l.text || "", x0: l.bbox.x0 / k, y0: l.bbox.y0 / k, x1: l.bbox.x1 / k, y1: l.bbox.y1 / k,
               words: (l.words || []).map(function (w) { return { t: w.text || "", x0: w.bbox.x0 / k, x1: w.bbox.x1 / k }; }) };
    }).filter(function (l) {
      if (SEG_RE.test(l.t) || BRAND_RE.test(l.t)) return false;
      l.v = kmFromLine(l.t);
      if (l.v !== null && !(l.v > 0 && l.v < 2000)) l.v = null;
      l.title = l.v === null && TITLE_RE.test(l.t) && !TIME_RE.test(l.t);
      return l.v !== null || TIME_RE.test(l.t) || l.title;
    });
  }
  // 줄 하나를 잘라 글자 높이가 충분하도록 키운다
  function cropCanvas(im, b, targetH, bw) {
    var x0 = Math.max(0, b.x0 - 8), y0 = Math.max(0, b.y0 - 6);
    var x1 = Math.min(im.naturalWidth, b.x1 + 12), y1 = Math.min(im.naturalHeight, b.y1 + 6);
    var w = x1 - x0, h = y1 - y0, k = Math.max(1, Math.min(8, targetH / h));
    var c = document.createElement("canvas");
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    var g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = "high";
    g.drawImage(im, x0, y0, w, h, 0, 0, c.width, c.height);
    if (bw) {
      var d = g.getImageData(0, 0, c.width, c.height), px = d.data;
      for (var i = 0; i < px.length; i += 4) {
        var v = (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) < bw ? 0 : 255;
        px[i] = px[i + 1] = px[i + 2] = v;
      }
      g.putImageData(d, 0, 0);
    }
    return c;
  }
  // deep: ‘다시 읽기’ 때 더 여러 방식으로 읽는다
  function readMapKm(im, deep) {
    var passes = [[3, 170, "11"], [3, 0, "11"]];
    var extra = [[3, 0, "3"], [2, 0, "11"], [4, 140, "11"]];
    var lines = [];
    function runPass(p) {
      var c = ocrCanvas(im, p[0], p[1]);
      return ocrRun(c, p[2]).then(function (res) { lines = lines.concat(summaryLines(res.data, c.scale)); });
    }
    function seq(list) {
      return list.reduce(function (pr, p) { return pr.then(function () { return runPass(p); }); }, Promise.resolve());
    }
    // unitless: ‘분’ 뒤만 자른 경우. km 글자를 못 읽어도 맨 앞 숫자를 거리로 본다
    function cropRead(box, variants, unitless) {
      var got = [];
      return variants.reduce(function (pr, cr) {
        return pr.then(function () {
          return ocrRun(cropCanvas(im, box, cr[0], cr[1]), cr[2] || "7").then(function (res) {
            (res.data.text || "").split("\n").forEach(function (t) {
              if (!t.trim() || SEG_RE.test(t) || BRAND_RE.test(t)) return;
              var v = kmFromLine(t);
              if (v === null && unitless) {
                var m = fixDigits(t).match(/(\d{1,4})(?:[.,](\d))?/);
                if (m) v = parseFloat(m[1] + (m[2] ? "." + m[2] : ""));
              }
              if (v !== null && v > 0 && v < 2000) got.push(v);
            });
          });
        });
      }, Promise.resolve()).then(function () { return got; });
    }
    function decide(votes) {
      var tally = {};
      votes.forEach(function (o) { var key = o.v.toFixed(1); tally[key] = tally[key] || { v: o.v, w: 0 }; tally[key].w += o.w; });
      var list = Object.keys(tally).map(function (key) { return tally[key]; }).sort(function (a, b) { return b.w - a.w || b.v - a.v; });
      var total = votes.reduce(function (sum, o) { return sum + o.w; }, 0);
      return { v: list[0].v, sure: list.length === 1 || list[0].w * 2 > total, cands: list.map(function (o) { return o.v; }) };
    }
    var variants = deep ? [[140, 0], [140, 170], [220, 0], [220, 170]] : [[140, 0], [140, 170]];
    return seq(passes).then(function () {
      if (!lines.some(function (l) { return l.v !== null; }) || deep) return seq(extra);
    }).then(function () {
      if (!lines.length) return null;
      // 같은 높이(±12px)의 줄을 한 묶음으로 보고 위에서부터 차례로 확인한다
      lines.sort(function (a, b) { return a.y0 - b.y0; });
      var groups = [];
      lines.forEach(function (l) {
        var g = groups[groups.length - 1];
        if (g && Math.abs(l.y0 - g[0].y0) <= 12) g.push(l); else groups.push([l]);
      });
      var W = im.naturalWidth, H = im.naturalHeight;
      // 오른쪽 아래 축척 막대(8km, 20km)는 뺀다
      groups = groups.filter(function (g) { return !(g[0].y0 > H * 0.88 && g[0].x0 > W * 0.55); });
      var i = 0;
      function tryGroup() {
        if (i >= groups.length || i >= 6) return Promise.resolve(null);
        var g = groups[i++], votes = [];
        g.forEach(function (l) { if (l.v !== null) votes.push({ v: l.v, w: 1 }); });
        var unitless = false;
        var b0 = g.reduce(function (a, b) { return (b.x1 - b.x0) > (a.x1 - a.x0) ? b : a; });
        var box;
        if (g.every(function (l) { return l.title; })) {
          // 네이버 경로 제목(1 실시간 추천) 바로 아래 줄이 요약(시간 · 거리)
          var h = b0.y1 - b0.y0;
          box = { x0: b0.x0, x1: Math.min(W, b0.x0 + 400), y0: b0.y1 + 2, y1: b0.y1 + Math.max(36, h * 2.6) };
        } else if (b0.v === null) {
          // 소요 시간 줄: ‘분’ 바로 뒤의 거리만 잘라 크게 읽는다 (작은 km 글씨를 놓치지 않게)
          var mw = (b0.words || []).filter(function (w) { return /분/.test(w.t); }).pop();
          var sx = mw ? mw.x1 + 1 : b0.x0;
          box = { x0: sx, x1: Math.min(W, sx + (mw ? 110 : 400)), y0: b0.y0 - 2, y1: b0.y1 + 2 };
          // ‘분’ 뒤에 숫자 조각이 함께 읽힌 경우에만 단위 없이 읽는다
          unitless = !!mw && (b0.words || []).some(function (w) { return w.x0 >= mw.x1 - 1 && /[0-9OoIl|]/.test(w.t); });
        } else {
          // 소요 시간 뒤에 거리가 붙어 있으므로 오른쪽으로 넓혀 자른다
          box = { x0: b0.x0, x1: Math.min(W, b0.x1 + (b0.v === null ? 220 : 20)), y0: b0.y0, y1: b0.y1 };
        }
        return cropRead(box, variants, unitless).then(function (got) {
          got.forEach(function (v) { votes.push({ v: v, w: 2 }); });
          return votes.length ? decide(votes) : tryGroup();
        });
      }
      return tryGroup();
    });
  }

  function findPrice(text) {
    var want = (S.date || "").replace(/-/g, ""), rows = [], header = null;
    text.split("\n").forEach(function (line) {
      var h = line.match(/(20\d\d)\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
      if (h && !header) header = h[1] + pad2(h[2]) + pad2(h[3]);
      if (/전일|대비/.test(line)) return;
      var ps = line.match(/\d,\d{3}\.\d{2}|\b\d{4}\.\d{2}\b/g);
      if (!ps) return;
      var digits = line.replace(/\D/g, "");
      rows.push({ prices: ps.map(function (p) { return parseFloat(p.replace(",", "")); }), mine: !!want && digits.indexOf(want) === 0 });
    });
    rows = rows.filter(function (r) { return r.prices.some(function (p) { return p > 500 && p < 5000; }); });
    if (!rows.length) return { header: header };
    var hit = rows.filter(function (r) { return r.mine; })[0];
    // 일간 하루 조회 결과는 전날·출발일 두 줄이다. 날짜를 못 읽으면 마지막 줄이 출발일이다.
    var row = hit || rows[rows.length - 1];
    var all = []; rows.forEach(function (r) { all = all.concat(r.prices); });
    return { header: header, value: row.prices.length === 1 ? row.prices[0] : null, cands: all, sure: !!hit || rows.length <= 2 };
  }
  function pad2(n) { return ("0" + n).slice(-2); }

  function offerValue(slot, field, v, unit, extra) {
    var cur = num(S[field]);
    var shown = field === "price" ? v.toFixed(2) : v.toFixed(1);
    if (cur === null) {
      S[field] = shown; S.demo[field] = false; mark(field === "price" ? "oilPrice" : slot + "Dist");
      syncInputs(); render();
      ocrMsg(slot, "캡처에서 읽어 입력함: <b>" + esc(withComma(shown)) + " " + unit + "</b> · 캡처의 숫자와 같은지 확인하세요." + (extra || ""), extra && /주의/.test(extra) ? "warn" : "ok");
    } else if (Math.abs(cur - v) > 1e-9) {
      ocrMsg(slot, "캡처에서 읽은 값 <b>" + esc(withComma(shown)) + " " + unit + "</b>이(가) 입력값과 다릅니다. " +
        '<button type="button" data-ocrapply="' + field + ":" + shown + ":" + slot + '">읽은 값 적용</button>' + (extra || ""), "warn");
    } else {
      ocrMsg(slot, "캡처의 값과 입력값이 같습니다: " + esc(withComma(shown)) + " " + unit + (extra || ""), extra && /주의/.test(extra) ? "warn" : "ok");
    }
  }

  function readCapture(slot, src, deep) {
    var my = ++OCR.seq[slot];
    if (slot === "back" && S.sameBack) { ocrMsg(slot, ""); return; }
    ocrMsg(slot, OCR.worker ? "캡처에서 숫자를 읽는 중…" : "캡처에서 숫자를 읽는 중… (처음 한 번 글자 인식 자료를 내려받습니다)");
    // 오피넷 표는 2배·기본 모드(3) 한 번, 지도는 readMapKm 의 여러 방식으로 읽는다
    var job = loadImg(src).then(function (im) {
      return slot === "oil" ? ocrRun(ocrCanvas(im, 2, 0), "3") : readMapKm(im, deep).then(function (km) { return { km: km }; });
    });
    job.then(function (res) {
      if (my !== OCR.seq[slot]) return;
      if (slot === "oil") {
        var text = res.data.text || "";
        var p = findPrice(text), want = (S.date || "").replace(/-/g, "");
        var extra = p.header && want && p.header !== want
          ? "<br>주의: 캡처의 조회 날짜(" + p.header.replace(/(\d{4})(\d\d)(\d\d)/, "$1-$2-$3") + ")가 출발일과 다릅니다." : "";
        if (p.value && p.sure) offerValue("oil", "price", p.value, "원/L", extra);
        else if (p.cands && p.cands.length) {
          ocrMsg("oil", "가격 후보를 찾았습니다. 출발일 값을 고르세요: " + p.cands.map(function (v) {
            return '<button type="button" data-ocrapply="price:' + v.toFixed(2) + ':oil">' + esc(withComma(v.toFixed(2))) + "</button>";
          }).join(" ") + extra, "warn");
        } else ocrMsg("oil", "캡처에서 가격을 읽지 못했습니다. 직접 입력하세요." + extra, "warn");
      } else {
        var km = res.km, field = slot === "out" ? "distOut" : "distBack";
        var again = ' <button type="button" data-reread="' + slot + '">다시 읽기</button>';
        if (!km) { ocrMsg(slot, "캡처에서 거리(km)를 읽지 못했습니다. 거리가 크게 보이게 캡처하거나 직접 입력하세요." + again, "warn"); return; }
        var others = km.cands.filter(function (v) { return v !== km.v; });
        var pick = others.length ? "<br>다른 후보: " + others.map(function (v) {
          return '<button type="button" data-ocrapply="' + field + ":" + v.toFixed(1) + ":" + slot + '">' + v.toFixed(1) + " km</button>";
        }).join(" ") : "";
        if (deep) { S[field] = ""; } // 다시 읽기는 읽은 값으로 바꾼다
        offerValue(slot, field, km.v, "km", (km.sure ? "" : "<br>주의: 읽을 때마다 값이 달랐습니다. 캡처의 숫자와 꼭 비교하세요.") + pick + again);
      }
    }).catch(function () {
      if (my !== OCR.seq[slot]) return;
      ocrMsg(slot, "글자 인식을 쓸 수 없습니다 (인터넷 연결 확인). 값을 직접 입력하세요.", "warn");
    });
  }
  document.addEventListener("click", function (e) {
    var rr = e.target.dataset && e.target.dataset.reread;
    if (rr) {
      if (!imgs[rr]) { alert("먼저 캡처를 첨부하세요."); return; }
      ocrMsg(rr, "더 꼼꼼하게 다시 읽는 중… (20~40초)");
      readCapture(rr, imgs[rr], true);
      return;
    }
    var a = e.target.dataset && e.target.dataset.ocrapply;
    if (!a) return;
    var p = a.split(":"), field = p[0], v = p[1], slot = p[2];
    S[field] = v; S.demo[field] = false; mark(field === "price" ? "oilPrice" : slot + "Dist");
    syncInputs(); render();
    ocrMsg(slot, "캡처에서 읽은 값을 적용함: " + esc(withComma(v)) + (field === "price" ? " 원/L" : " km"), "ok");
  });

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
  var GEO = { kakao: null, kakaoFail: false, lastOsm: 0, seq: { office: 0, dest: 0 }, cands: { office: [], dest: [] }, mode: { office: "", dest: "" } };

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

  // 주소 정리: 우편번호, 괄호 속 동 이름, 쉼표 뒤 층·호수는 검색에 방해가 되어 뺀다
  function cleanAddr(a) {
    return String(a || "").replace(/^\s*\(?\d{5}\)?\s*/, "").replace(/\([^)]*\)/g, " ")
      .split(",")[0].replace(/\s+\d+\s*층.*$/, "").replace(/\s+/g, " ").trim();
  }
  function kakaoCall(fn) {
    return new Promise(function (res, rej) {
      var sv = window.kakao.maps.services, done = false;
      var t = setTimeout(function () { if (!done) { done = true; rej(new Error("timeout")); } }, 8000);
      fn(sv, function (r, st) {
        if (done) return; done = true; clearTimeout(t);
        if (st === sv.Status.ERROR) { GEO.kakaoErr = true; rej(new Error("kakao")); return; }
        res(st === sv.Status.OK ? r : []);
      });
    });
  }
  function kakaoAddr(q) {
    return kakaoCall(function (sv, cb) { new sv.Geocoder().addressSearch(q, cb); }).then(function (r) {
      return r.map(function (x) {
        var road = x.road_address, jib = x.address;
        return {
          name: (road && road.building_name) || "",
          addr: (road && road.address_name) || (jib && jib.address_name) || x.address_name,
          lat: +x.y, lng: +x.x,
          exact: x.address_type === "ROAD_ADDR" || x.address_type === "REGION_ADDR", src: "카카오 주소"
        };
      });
    });
  }
  function kakaoPlace(q) {
    return kakaoCall(function (sv, cb) { new sv.Places().keywordSearch(q, cb); }).then(function (r) {
      return r.slice(0, 5).map(function (x) {
        return { name: x.place_name, addr: x.road_address_name || x.address_name, lat: +x.y, lng: +x.x, exact: true, src: "카카오 장소" };
      });
    });
  }
  // 주소가 있으면 주소 검색을 먼저 한다 (번지까지 정확). 없을 때만 장소 이름으로 찾는다.
  function kakaoSearch(name, addr) {
    var q = cleanAddr(addr);
    var first = q ? kakaoAddr(q) : Promise.resolve([]);
    return first.then(function (r) {
      if (r.length) return r;
      if (name) return kakaoPlace(name);
      return q ? kakaoPlace(q) : [];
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

  function applyGeo(kind, c, mode) {
    var p = kind === "office" ? S.office : S.dest;
    p.lat = c.lat.toFixed(6); p.lng = c.lng.toFixed(6);
    // 시·도 없이 짧게 쓴 주소(예: 평천1길 7)는 찾은 전체 주소로 바꾼다
    var shortAddr = p.addr.trim() && !/^\S*(시|도)\s/.test(p.addr.trim()) && !/^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)/.test(p.addr.trim());
    if (c.addr && (mode === "name" || mode === "pick" || !p.addr.trim() || shortAddr)) p.addr = c.addr;
    if (!p.name.trim() && c.name) p.name = c.name;
    p.geoAuto = true;
    syncInputs();
    var check = "https://map.kakao.com/link/map/" + encodeURIComponent(cleanName(p.name || c.name || "위치")) + "," + p.lat + "," + p.lng;
    geoStatus(kind, (c.src === "OpenStreetMap" && (GEO.kakaoFail || GEO.kakaoErr) ? "카카오 검색을 쓸 수 없어 OpenStreetMap으로 찾음 (" + esc(location.origin) + " 이 카카오 앱 도메인에 등록되어 있는지 확인) · " : "") + "좌표 입력됨 · " + esc(c.src) + " · " + qualityText(c) +
      ' · <a href="' + check + '" target="_blank" rel="noopener">지도에서 위치 확인</a>', c.exact ? "ok" : "warn");
    render();
  }

  // mode: "name" 이름이 바뀜 → 이름으로 찾아 주소·좌표를 바꾼다
  //       "addr" 주소가 바뀜 → 주소로 찾아 좌표를 바꾼다
  //       "button" 좌표 찾기 버튼 → 이름·주소로 찾아 좌표를 바꾼다
  function geoFind(kind, mode) {
    var p = kind === "office" ? S.office : S.dest;
    var name = p.name.trim(), addr = p.addr.trim();
    if (mode === "name") addr = "";
    if (mode === "addr") name = "";
    if (!name && !addr) { if (mode === "button") geoStatus(kind, "이름이나 주소를 먼저 입력하세요.", "warn"); return; }
    // 지도에서 고른 위치는 이름만 바꿀 때 그대로 둔다
    if (p.pinned && mode === "name") { geoStatus(kind, "지도에서 고른 위치를 그대로 씁니다. 다시 찾으려면 ‘좌표 찾기’를 누르세요.", "ok"); save(); return; }
    p.pinned = false;
    // 이전 장소의 좌표가 남지 않도록 먼저 비운다
    p.lat = ""; p.lng = ""; p.geoAuto = false; syncInputs(); render();
    var my = ++GEO.seq[kind];
    geoStatus(kind, "좌표 찾는 중…");
    geoEl(kind, "GeoList").innerHTML = "";
    kakaoReady().then(function (k) {
      if (!k) return osmSearch(name, addr).then(function (r) { return { list: r, kakao: false }; });
      // 카카오 결과가 없거나 오류이면 OpenStreetMap 으로 다시 찾는다
      return kakaoSearch(name, addr).then(function (r) {
        if (r.length) return { list: r, kakao: true };
        return osmSearch(name, addr).then(function (o) { return { list: o, kakao: false }; });
      });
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
        geoStatus(kind, "좌표를 찾지 못했습니다. 지도에서 확인해 위도·경도를 직접 넣으세요.", "warn");
        return;
      }
      geoEl(kind, "GeoList").innerHTML = list.length > 1 || !list[0].exact ? list.map(function (c, i) {
        return '<button type="button" data-geopick="' + kind + ":" + i + '">' + esc(c.name ? c.name + " · " : "") + esc(c.addr) +
          '<span class="q ' + (c.exact ? "exact" : "approx") + '">[' + qualityText(c) + "]</span></button>";
      }).join("") : "";
      GEO.mode[kind] = mode;
      if (list[0].exact) applyGeo(kind, list[0], mode);
      else geoStatus(kind, "정확히 일치하는 결과가 없습니다. 후보를 고르거나 좌표를 직접 넣으세요.", "warn");
    }).catch(function () {
      if (my !== GEO.seq[kind]) return;
      geoStatus(kind, "좌표 검색에 실패했습니다. 인터넷 연결을 확인하거나 좌표를 직접 넣으세요.", "warn");
    });
  }

  ["office", "dest"].forEach(function (kind) {
    $(kind + "Name").addEventListener("change", function () { geoFind(kind, "name"); });
    $(kind + "Addr").addEventListener("change", function () { geoFind(kind, "addr"); });
    [kind + "Lat", kind + "Lng"].forEach(function (id) {
      $(id).addEventListener("input", function () { (kind === "office" ? S.office : S.dest).geoAuto = false; save(); });
    });
  });

  // ---------- 경유지 입력 ----------
  function renderVia() {
    var box = $("viaList");
    if (!box) return;
    var list = S.via || [];
    // 입력 중인 칸은 다시 그리지 않는다 (글자 입력이 끊기지 않게)
    if (box.dataset.n !== String(list.length) || box.dataset.key !== viaKey()) {
      if (box.dataset.force === "1" || !box.contains(document.activeElement)) {
        box.dataset.force = "";
        box.innerHTML = list.map(function (v, i) {
          var where = validCoord(v.lat, v.lng)
            ? '<span class="geo-status ok">' + esc(v.addr || "") + " · 좌표 " + esc(v.lat) + ", " + esc(v.lng) + "</span>"
            : '<span class="geo-status warn">위치 미정: ‘찾기’ 또는 ‘지도에서 선택’</span>';
          return '<div class="via-row" data-i="' + i + '"><b>경유지' + (i + 1) + "</b>" +
            '<input type="text" data-via="name" value="' + esc(v.name || "") + '" placeholder="이름 (예: 구미사무소)">' +
            '<input type="text" data-via="addr" value="' + esc(v.addr || "") + '" placeholder="주소 (예: 경북 구미시 봉곡로10길 11-11)">' +
            '<span class="via-btns"><button type="button" data-viafind="' + i + '">찾기</button>' +
            '<button type="button" class="mappick" data-viamap="' + i + '">지도에서 선택</button>' +
            (i > 0 ? '<button type="button" data-viaup="' + i + '" title="위로">▲</button>' : "") +
            '<button type="button" data-viadel="' + i + '" title="삭제">삭제</button></span>' +
            '<div class="via-where">' + where + '</div><div class="geo-list" data-vialist="' + i + '"></div></div>';
        }).join("");
        box.dataset.n = String(list.length); box.dataset.key = viaKey();
      }
    }
    $("btnVia").disabled = list.length >= VIA_MAX;
    $("btnVia").textContent = list.length >= VIA_MAX ? "경유지는 최대 4곳" : "+ 경유지 추가";
    $("viaBackBox").classList.toggle("hidden", !list.length);
    $("viaLabel").classList.toggle("hidden", !list.length);
    $("viaBack").checked = !!S.viaBack;
  }
  function viaRedraw() { $("viaList").dataset.n = ""; $("viaList").dataset.force = "1"; render(); }
  // keepName: 주소만 넣고 찾은 경우 근처 장소 이름을 경유지 이름으로 쓰지 않는다
  function viaSet(i, c, keepName) {
    var v = S.via[i]; if (!v) return;
    v.lat = c.lat.toFixed(6); v.lng = c.lng.toFixed(6);
    if (c.addr) { v.addr = c.addr; v.addrAuto = true; }
    if (!v.name && c.name && !keepName) v.name = c.name;
    viaRedraw();
  }
  function viaFind(i) {
    var v = S.via[i]; if (!v) return;
    var name = (v.name || "").trim(), addr = (v.addr || "").trim();
    if (!name && !addr) { alert("경유지 이름이나 주소를 먼저 넣으세요."); return; }
    var row = document.querySelector('.via-row[data-i="' + i + '"] .via-where');
    if (row) row.innerHTML = '<span class="geo-status">찾는 중…</span>';
    kakaoReady().then(function (k) {
      if (!k) return osmSearch(name, addr);
      return kakaoSearch(name, addr).then(function (r) { return r.length ? r : osmSearch(name, addr); });
    }).then(function (r) {
      if (!r.length) { if (row) row.innerHTML = '<span class="geo-status warn">찾지 못했습니다. ‘지도에서 선택’을 쓰세요.</span>'; return; }
      GEO.viaCands = r.slice(0, 5);
      viaSet(i, r[0], !name);
      if (r.length > 1) {
        var l = document.querySelector('[data-vialist="' + i + '"]');
        if (l) l.innerHTML = "다른 후보: " + GEO.viaCands.map(function (c, j) {
          return '<button type="button" data-viapick="' + i + ":" + j + '">' + esc(c.name ? c.name + " · " : "") + esc(c.addr) + "</button>";
        }).join("");
      }
    }).catch(function () { if (row) row.innerHTML = '<span class="geo-status warn">검색에 실패했습니다. ‘지도에서 선택’을 쓰세요.</span>'; });
  }
  $("btnVia").addEventListener("click", function () {
    S.via = S.via || [];
    if (S.via.length >= VIA_MAX) return;
    S.via.push({ name: "", addr: "", lat: "", lng: "" });
    viaRedraw();
    var inputs = document.querySelectorAll('.via-row[data-i="' + (S.via.length - 1) + '"] input');
    if (inputs[0]) inputs[0].focus();
  });
  $("viaBack").addEventListener("change", function (e) { S.viaBack = e.target.checked; render(); });
  $("viaList").addEventListener("input", function (e) {
    var f = e.target.dataset.via, row = e.target.closest(".via-row");
    if (!f || !row) return;
    var v = S.via[+row.dataset.i];
    v[f] = e.target.value; v.lat = ""; v.lng = ""; // 바뀐 이름·주소로 다시 찾게 한다
    // 이름을 고치면 이전 검색으로 채운 주소를 비운다 (새 이름으로 다시 찾게)
    if (f === "name" && v.addrAuto) {
      v.addr = ""; v.addrAuto = false;
      var ai = row.querySelector('input[data-via="addr"]'); if (ai) ai.value = "";
      var gl = row.querySelector(".geo-list"); if (gl) gl.innerHTML = "";
    }
    if (f === "addr") v.addrAuto = false;
    $("viaList").dataset.key = viaKey();
    render();
  });
  $("viaList").addEventListener("change", function (e) {
    var row = e.target.closest(".via-row");
    if (e.target.dataset.via && row) viaFind(+row.dataset.i);
  });
  $("viaList").addEventListener("click", function (e) {
    var ds = e.target.dataset || {};
    if (ds.viafind) viaFind(+ds.viafind);
    else if (ds.viadel) { S.via.splice(+ds.viadel, 1); viaRedraw(); }
    else if (ds.viaup) { var i = +ds.viaup, t = S.via[i]; S.via[i] = S.via[i - 1]; S.via[i - 1] = t; viaRedraw(); }
    else if (ds.viapick) { var p = ds.viapick.split(":"), c = (GEO.viaCands || [])[+p[1]]; if (c) { S.via[+p[0]].addr = ""; viaSet(+p[0], c); } }
    else if (ds.viamap) {
      var i2 = +ds.viamap, v = S.via[i2];
      mapPick("via", { label: "경유지" + (i2 + 1), place: v, onPick: function (pk) {
        v.lat = pk.lat.toFixed(6); v.lng = pk.lng.toFixed(6);
        if (pk.addr) { v.addr = pk.addr; v.addrAuto = true; }
        if (!v.name && pk.name) v.name = pk.name;
        viaRedraw();
      } });
    }
  });

  // ---------- 지도에서 위치 고르기 (카카오 지도) ----------
  // opts: 경유지처럼 다른 대상에 쓸 때 { label, place, onPick(picked) }
  function mapPick(kind, opts) {
    var label = opts ? opts.label : (kind === "office" ? "출발지" : "도착지");
    var p = opts ? opts.place : (kind === "office" ? S.office : S.dest);
    kakaoReady().then(function (k) {
      if (!k || !window.kakao || !window.kakao.maps || !window.kakao.maps.Map) {
        alert("카카오 지도를 불러오지 못했습니다. " + location.origin + " 이 카카오 앱 도메인에 등록되어 있는지 확인하세요.");
        return;
      }
      var M = window.kakao.maps, sv = M.services;
      var box = document.createElement("div");
      box.className = "mapdlg";
      box.innerHTML =
        '<div class="mapdlg-in">' +
        '<div class="mapdlg-head"><strong>지도에서 ' + label + ' 선택</strong>' +
        '<span>지도를 눌러 ' + label + ' 위치를 찍으세요. 확대·이동은 마우스 휠과 끌기로 합니다.</span></div>' +
        '<div class="mapdlg-search"><input type="text" placeholder="주소나 장소 이름으로 지도 이동 (예: 대구광역시 북구 동암로 64)">' +
        '<button type="button" data-m="find">찾기</button></div>' +
        '<div class="mapdlg-list"></div>' +
        '<div class="mapdlg-map"></div>' +
        '<div class="mapdlg-info">아직 고른 위치가 없습니다.</div>' +
        '<div class="mapdlg-foot"><button type="button" class="primary" data-m="ok" disabled>이 위치를 ' + label + '로 선택</button>' +
        '<button type="button" data-m="cancel">취소</button></div></div>';
      document.body.appendChild(box);
      var el = box.querySelector(".mapdlg-map"), info = box.querySelector(".mapdlg-info"), okBtn = box.querySelector('[data-m="ok"]');
      var input = box.querySelector("input"), list = box.querySelector(".mapdlg-list");
      var start = validCoord(p.lat, p.lng) ? new M.LatLng(+p.lat, +p.lng) : new M.LatLng(35.944681, 128.557861);
      var map = new M.Map(el, { center: start, level: validCoord(p.lat, p.lng) ? 3 : 8 });
      map.addControl(new M.ZoomControl(), M.ControlPosition.RIGHT);
      var marker = new M.Marker({ position: start, map: validCoord(p.lat, p.lng) ? map : null });
      var picked = null, geocoder = new sv.Geocoder();

      function choose(latlng, placeName) {
        marker.setPosition(latlng); marker.setMap(map);
        picked = { lat: latlng.getLat(), lng: latlng.getLng(), addr: "", jibun: "", name: placeName || "" };
        okBtn.disabled = false;
        info.textContent = "주소 확인 중… (" + picked.lat.toFixed(6) + ", " + picked.lng.toFixed(6) + ")";
        geocoder.coord2Address(picked.lng, picked.lat, function (r, st) {
          if (st === sv.Status.OK && r[0]) {
            var road = r[0].road_address, jib = r[0].address;
            picked.addr = road ? road.address_name : (jib ? jib.address_name : "");
            picked.jibun = jib ? jib.address_name : "";
            if (!picked.name && road && road.building_name) picked.name = road.building_name;
          }
          info.innerHTML = "선택한 위치: <b>" + esc(picked.addr || "주소 없음") + "</b>" +
            (picked.jibun && picked.jibun !== picked.addr ? " (지번 " + esc(picked.jibun) + ")" : "") +
            (picked.name ? " · " + esc(picked.name) : "") +
            " · 좌표 " + picked.lat.toFixed(6) + ", " + picked.lng.toFixed(6);
        });
      }
      M.event.addListener(map, "click", function (e) { choose(e.latLng); });
      setTimeout(function () { map.relayout(); map.setCenter(start); }, 50);

      function find() {
        var q = input.value.trim();
        if (!q) return;
        list.innerHTML = "찾는 중…";
        kakaoAddr(cleanAddr(q)).then(function (r) { return r.length ? r : kakaoPlace(q); }).then(function (r) {
          if (!r.length) { list.textContent = "결과가 없습니다. 지도를 직접 움직여 찍으세요."; return; }
          list.innerHTML = r.slice(0, 5).map(function (c, i) {
            return '<button type="button" data-i="' + i + '">' + esc(c.name ? c.name + " · " : "") + esc(c.addr) + "</button>";
          }).join("");
          list.onclick = function (e) {
            var c = r[+e.target.dataset.i]; if (!c) return;
            var ll = new M.LatLng(c.lat, c.lng); map.setLevel(3); map.setCenter(ll); choose(ll, c.name);
          };
          var c0 = r[0], ll0 = new M.LatLng(c0.lat, c0.lng); map.setLevel(3); map.setCenter(ll0); choose(ll0, c0.name);
        }).catch(function () { list.textContent = "검색에 실패했습니다. 지도를 직접 움직여 찍으세요."; });
      }
      input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); find(); } });
      input.value = p.addr || p.name || "";
      function close() { document.body.removeChild(box); document.removeEventListener("keydown", esc1); }
      function esc1(e) { if (e.key === "Escape") close(); }
      document.addEventListener("keydown", esc1);
      box.addEventListener("click", function (e) {
        var m = e.target.dataset && e.target.dataset.m;
        if (m === "find") find();
        else if (m === "cancel" || e.target === box) close();
        else if (m === "ok" && picked && opts) { close(); opts.onPick(picked); }
        else if (m === "ok" && picked) {
          // 목록 장소를 고른 상태였으면 직접 입력으로 바꾼다
          if (kind === "office" && S.officeId !== CUSTOM) { S.officeId = CUSTOM; S.office = { name: "", addr: "", lat: "", lng: "", geoAuto: false }; p = S.office; }
          if (kind === "dest" && S.destId !== CUSTOM) { S.destId = CUSTOM; S.dest = { name: "", addr: "", lat: "", lng: "", geoAuto: false }; p = S.dest; }
          p.lat = picked.lat.toFixed(6); p.lng = picked.lng.toFixed(6);
          if (picked.addr) p.addr = picked.addr;
          if (!p.name.trim() && picked.name) p.name = picked.name;
          p.geoAuto = false; p.pinned = true;
          close(); syncInputs(); render();
          var check = "https://map.kakao.com/link/map/" + encodeURIComponent(cleanName(p.name || label)) + "," + p.lat + "," + p.lng;
          geoStatus(kind, "지도에서 고른 위치 입력됨 · " + esc(p.addr) + ' · <a href="' + check + '" target="_blank" rel="noopener">지도에서 위치 확인</a>' +
            (p.name.trim() ? "" : " · 이름을 입력하세요."), p.name.trim() ? "ok" : "warn");
          geoEl(kind, "GeoList").innerHTML = "";
        }
      });
      if (!validCoord(p.lat, p.lng) && input.value) find();
    });
  }

  // ---------- 화면 캡처 (지도 창 공유 → 범위 지정) ----------
  var SHARE = { stream: null, video: null };
  function shareStatus() {
    var on = !!SHARE.stream;
    $("shareStatus").textContent = on ? "연결됨: 지도 창 화면을 캡처할 수 있습니다." : "연결 안 됨";
    $("shareStatus").className = "geo-status" + (on ? " ok" : "");
    $("btnUnshare").classList.toggle("hidden", !on);
    $("btnShare").textContent = on ? "다른 창으로 다시 연결" : "지도 창 연결";
  }
  function stopShare() {
    if (SHARE.stream) SHARE.stream.getTracks().forEach(function (t) { t.stop(); });
    SHARE.stream = null; SHARE.video = null; shareStatus();
  }
  function startShare() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      alert("이 브라우저는 화면 공유 캡처를 지원하지 않습니다. 운영체제 범위 캡처 후 붙여넣기를 쓰세요.");
      return Promise.reject(new Error("unsupported"));
    }
    var ctrl = window.CaptureController ? new window.CaptureController() : null;
    var opts = { video: { displaySurface: "browser" }, audio: false, selfBrowserSurface: "exclude", surfaceSwitching: "include" };
    if (ctrl) opts.controller = ctrl;
    return navigator.mediaDevices.getDisplayMedia(opts).then(function (stream) {
      try { if (ctrl) ctrl.setFocusBehavior("no-focus-change"); } catch (e) { /* 지원 안 함 */ }
      stopShare();
      var v = document.createElement("video");
      v.muted = true; v.playsInline = true; v.srcObject = stream;
      SHARE.stream = stream; SHARE.video = v;
      stream.getVideoTracks()[0].addEventListener("ended", stopShare);
      shareStatus();
      return v.play().then(function () { return new Promise(function (r) { setTimeout(r, 400); }); });
    });
  }
  function grabFrame() {
    var v = SHARE.video, c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d").drawImage(v, 0, 0);
    return c;
  }
  function screenShot(slot) {
    var ready = SHARE.stream ? Promise.resolve() : startShare();
    ready.then(function () { cropDialog(slot, grabFrame()); }).catch(function () { /* 취소 */ });
  }

  // 범위 지정 창: 마우스로 끌어 범위를 고른다
  function cropDialog(slot, frame) {
    var box = document.createElement("div");
    box.className = "crop";
    box.innerHTML = '<div class="crop-bar">마우스로 끌어 캡처할 범위를 지정하세요. 출발지·목적지·경로선·거리(또는 날짜·유종·가격)가 들어가야 합니다.</div>' +
      '<div class="crop-stage"></div>' +
      '<div class="crop-bar"><button type="button" data-c="sel" class="primary">선택 범위 첨부</button>' +
      '<button type="button" data-c="all">전체 화면 첨부</button><button type="button" data-c="again">다시 찍기</button>' +
      '<button type="button" data-c="cancel">취소</button></div>';
    var stage = box.querySelector(".crop-stage"), sel = document.createElement("div");
    sel.className = "crop-sel hidden";
    stage.appendChild(frame); stage.appendChild(sel);
    document.body.appendChild(box);
    var r = null, start = null;
    function pos(e) {
      var b = frame.getBoundingClientRect();
      return { x: Math.min(Math.max(e.clientX - b.left, 0), b.width), y: Math.min(Math.max(e.clientY - b.top, 0), b.height) };
    }
    function draw() {
      if (!r) { sel.classList.add("hidden"); return; }
      sel.classList.remove("hidden");
      sel.style.left = r.x + "px"; sel.style.top = r.y + "px"; sel.style.width = r.w + "px"; sel.style.height = r.h + "px";
    }
    stage.addEventListener("mousedown", function (e) { e.preventDefault(); start = pos(e); r = null; draw(); });
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
    function move(e) {
      if (!start) return;
      var p = pos(e);
      r = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) };
      draw();
    }
    function up() { start = null; if (r && (r.w < 8 || r.h < 8)) { r = null; draw(); } }
    function close() {
      window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up);
      document.body.removeChild(box);
    }
    function attach(canvas) {
      canvas.toBlob(function (b) { if (b) setImage(slot, new File([b], "capture.png", { type: "image/png" })); }, "image/png");
    }
    box.addEventListener("click", function (e) {
      var c = e.target.dataset && e.target.dataset.c;
      if (!c) return;
      if (c === "cancel") { close(); return; }
      if (c === "again") { close(); if (SHARE.stream) cropDialog(slot, grabFrame()); return; }
      if (c === "all") { close(); attach(frame); return; }
      if (!r) { alert("먼저 마우스로 범위를 끌어 지정하세요. 전체를 쓰려면 ‘전체 화면 첨부’를 누르세요."); return; }
      var k = frame.width / frame.getBoundingClientRect().width, out = document.createElement("canvas");
      out.width = Math.round(r.w * k); out.height = Math.round(r.h * k);
      out.getContext("2d").drawImage(frame, Math.round(r.x * k), Math.round(r.y * k), out.width, out.height, 0, 0, out.width, out.height);
      close(); attach(out);
    });
  }
  $("btnShare").addEventListener("click", function () { startShare().catch(function () { /* 취소 */ }); });
  $("btnUnshare").addEventListener("click", stopShare);

  // ---------- 입력 연결 ----------
  function bind(id, fn) { $(id).addEventListener("input", function (e) { fn(e.target.value); render(); }); }

  bind("date", function (v) { S.date = v; $("endDate").min = v || ""; });
  bind("endDate", function (v) { S.endDate = v; });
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
  bind("note", function (v) { S.note = v; });
  bind("priceDate", function (v) { S.priceDate = v; });
  bind("kmPerL", function (v) { S.kmPerL = v; });
  $("rounding").addEventListener("change", function (e) { S.rounding = e.target.value; render(); });
  $("sameBack").addEventListener("change", function (e) { S.sameBack = e.target.checked; S.sig.backDist = null; syncInputs(); render(); });
  document.querySelectorAll("input[name=trip]").forEach(function (r) { r.addEventListener("change", function () { S.trip = r.value; render(); }); });
  $("layout").addEventListener("change", function (e) { S.layout = e.target.value; render(); });
  $("pending").addEventListener("change", function (e) { S.pending = e.target.checked; render(); });

  document.addEventListener("click", function (e) {
    var b = e.target.closest("button");
    if (!b) return;
    var ds = b.dataset;
    if (ds.goto) goTo(ds.goto);
    else if (ds.open) openRoute(ds.open);
    else if (ds.copy) {
      var p = ds.copy.split("-"), en = ends(p[0]), pl = p[1] === "from" ? en.from : en.to;
      if (!placeOk(pl)) { alert("장소의 이름과 주소를 먼저 정하세요."); return; }
      copyText(pl.addr || pl.name, b);
    }
    else if (ds.paste) pasteFromClipboard(ds.paste);
    else if (ds.shot) screenShot(ds.shot);
    else if (ds.geo) geoFind(ds.geo, "button");
    else if (ds.mappick) mapPick(ds.mappick);
    else if (ds.geopick) {
      var gp = ds.geopick.split(":"), cand = GEO.cands[gp[0]][+gp[1]];
      if (cand) applyGeo(gp[0], cand, "pick");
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
      openMapWindow(S.scope === "regional" ? "https://www.opinet.co.kr/user/dopospdrg/dopOsPdrgAreaView.do" : OPINET.national);
      return;
    }
    var form = document.createElement("form"), f = opinetFields();
    if (!openMapWindow("about:blank")) return;
    form.method = "POST"; form.target = MAP_WIN;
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
  // PDF 저장 창은 문서 제목을 파일명으로 제안한다. 인쇄하는 동안만 바꾼다.
  var pageTitle = document.title;
  function pdfName() {
    var d = getDest();
    var dest = String((d && d.name) || "목적지").replace(/[\\\/:*?"<>|]/g, " ").trim();
    return "출장실비정산_" + (S.date || "날짜미입력") + "_" + dest;
  }
  window.addEventListener("beforeprint", function () { document.title = pdfName(); });
  window.addEventListener("afterprint", function () { document.title = pageTitle; });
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
  function fillDemo() {
    S = defaults();
    S.date = "2026-12-03";
    S.officeId = "dn-main";
    S.destSido = "대전광역시"; S.destSigungu = "서구"; S.destId = "p-daejeon-gov";
    S.fuel = "diesel"; S.scope = "national"; S.map = "kakao"; S.priceDate = "2026-12-03";
    S.distOut = "72.4"; S.distBack = "73.6"; S.price = "1825.19";
    S.demo = { distOut: true, distBack: true, price: true, out: true, back: true, oil: true };
    imgs.out = demoImage(["가는 편: 동북지방데이터청 → 정부대전청사", "카카오맵 · 자동차 · 거리 72.4km (시연용 예시)"], "#1f5fbf");
    imgs.back = demoImage(["오는 편: 정부대전청사 → 동북지방데이터청", "카카오맵 · 자동차 · 거리 73.6km (시연용 예시)"], "#1d7a3a");
    imgs.oil = demoImage(["오피넷 평균판매가격 · 2026-12-03 · 일간", "자동차용경유 · 전국 평균 · 1,825.19원/L (시연용 예시)"], "#8a5a00");
    ["outImg", "outDist", "backImg", "backDist", "oilImg", "oilPrice"].forEach(mark);
    syncInputs(); render();
  }

  // 파일을 직접 열면(file://) 카카오 지도·주소 검색이 막힌다. 화면 위에 알린다.
  if (location.protocol === "file:") {
    var warnBox = document.createElement("div");
    warnBox.className = "notice filewarn no-print";
    warnBox.innerHTML = "<b>파일을 직접 열었습니다.</b> 이 상태에서는 카카오 주소 검색·지도 선택이 되지 않고 대략 위치만 찾습니다. " +
      '배포 주소 <a href="https://ubaldos00-ship-it.github.io/chuljang/">https://ubaldos00-ship-it.github.io/chuljang/</a> 로 여세요. ' +
      "내 컴퓨터에서 쓰려면 터미널에서 이 폴더로 이동해 <code>python3 -m http.server 8810</code> 을 실행하고 http://localhost:8810 을 여세요.";
    var main = document.querySelector("main");
    main.parentNode.insertBefore(warnBox, main);
  }

  syncInputs();
  render();
  // 주소 끝에 ?demo=1 을 붙이면 시연용 예시로 바로 연다.
  if (/[?&]demo=1\b/.test(location.search)) fillDemo();
})();
