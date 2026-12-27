(function () {
  'use strict';

  /* ============================================================
     0. 설정 — 서버(Supabase)는 '전국 도서관 실시간 대출 조회'만 대신 해 줍니다.
        (우리동네 책찾기 winterbear1230/books 의 공개 조회 함수 nw_lib_* 를 그대로 씁니다)
     ============================================================ */
  var CONFIG = {
    SUPABASE_URL: 'https://tuejokazctxejnpjmwwt.supabase.co',
    SUPABASE_ANON_KEY: 'sb_publishable_bjAGvM3zPJvP1xX1dU2QnA_k5HhXIVy'
  };

  /* 이 기기에만 저장하는 열쇠 — 같은 도메인(winterbear1230.github.io)의 다른 앱과
     절대 겹치지 않도록 이 앱 전용 접두어 mb.v1.* 를 씁니다. */
  var PREFIX = 'mb.v1.';
  var KEYS = {
    shelf: PREFIX + 'shelf',        // 내 서재에 담은 책 key 목록
    customBooks: PREFIX + 'customBooks', // 내 서재에 직접 추가한 책 목록 (이 기기에만)
    libFavs: PREFIX + 'libFavs',    // 즐겨찾기 도서관 key 목록
    lib: PREFIX + 'lib',            // 우리동네 도서관 key
    avail: PREFIX + 'avail',        // 도서관 대출 가능 캐시 { libKey: { bookKey: {a,n,t} } }
    read: PREFIX + 'read'           // ✅ 읽음 표시한 책 key 목록 (기본 337권 + 직접 추가한 책)
  };
  var AVAIL_TTL = 6 * 60 * 60 * 1000;  // 6시간
  var LIB_CHUNK = 8;                   // check_start 한 묶음 최대 권수
  var LIB_CHUNK_PAUSE = 400;           // 묶음 사이 숨 고르기(ms)
  var LIB_POLL_BATCH = 15;             // check_result 한 번에 물어볼 요청 수
  var PICK_LIMIT = 80;

    /* 지원 도서관 — built:true 인 곳만 실시간 조회가 됩니다. */
  var LIBS = [
    { key: 'seoul',    region: '서울', name: '서울도서관', built: true,
      note: '책마다 소장 상세를 한 번 더 받아 와서 조금 느릴 수 있어요.',
      site: 'https://lib.seoul.go.kr/main/searchBrief?st=KWRD&si=TOTAL&sts=Y&searchType=&q=' },
    { key: 'sen',      region: '서울', name: '서울특별시교육청 통합도서관 · 23곳', built: true,
      note: '정독·남산·종로·송파·양천 등 서울교육청 도서관 23곳을 함께 찾아요.',
      site: 'https://lib.sen.go.kr/lib/intro/search/index.do?menu_idx=40&editMode=normal&search_type=titlecollquery&officeNm=%EC%A0%84%EC%B2%B4&mainSearchType=on&search_text=' },
    { key: 'busan',  region: '부산', name: '부산도서관 · 시립 통합', built: true,
      site: 'https://library.busan.go.kr/busanlibrary/intro/search/index.do?menu_idx=9&booktype=BOOK&search_text=' },
    { key: 'incheon',  region: '인천', name: '인천광역시 통합도서관 · 8곳', built: true,
      engine: 'incheon',
      note: '인천·청라국제·청라호수·영종하늘·마전·송도국제기구 등 8곳을 함께 찾아요.',
      site: 'https://www.incheonlib.go.kr/itg/sch/ssch/list.do?mnidx=664&searchKeyword=' },
    { key: 'daegu-beomeo',  region: '대구',   name: '범어도서관', built: true,
      note: '도서관 서버가 느릴 때는 조회가 시간 초과될 수 있어요.',
      site: 'https://library.daegu.go.kr/beomeo/intro/search/index.do?menu_idx=9&booktype=BOOK&title=' },
    { key: 'daegu-suseong', region: '대구',   name: '수성도서관', built: true,
      site: 'https://library.daegu.go.kr/suseong/intro/search/index.do?menu_idx=9&booktype=BOOK&title=' },
    { key: 'daejeon', region: '대전', name: '대전공공도서관 · 시 전체', built: false,
      note: '사이트가 봇 확인용 리디렉션을 걸어 서버 자동 조회가 막혀 있어요. 사이트에서 직접 확인해 주세요.',
      site: 'https://www.u-library.kr/search/tot/result?st=KWRD&si=TOTAL&lmt0=TOTAL&searchType=tot&q=' },
    { key: 'gwangju',  region: '광주·전남', name: '광주통합도서관(교육청)', built: false,
      site: 'https://lib.jge.go.kr/main/site/search/bookSearch.do?search_txt=' },
    { key: 'ulsan',  region: '울산', name: '울산도서관 포털 · 시 전체', built: true,
      note: '청구기호·소장처는 나오고, 대출가능 여부는 도서관에 문의로 표시될 수 있어요.',
      site: 'https://library.ulsan.go.kr/lib/lib/unit/search/localList.do?searchword=' },
    { key: 'sejong',   region: '세종', name: '세종시립도서관', built: false,
      site: 'https://lib.sejong.go.kr/' },
    { key: 'gyeonggi', region: '경기', name: '경기도교육청 통합도서관 · 11곳', built: true,
      engine: 'goe',
      site: 'https://lib.goe.go.kr/lib/intro/search/index.do?menu_idx=10&search_text=' },
    { key: 'gyeongnam', region: '경남', name: '경남교육청 통합도서관', built: false,
      site: 'https://lib.gne.go.kr/' },
    { key: 'gyeongbuk', region: '경북', name: '경북도서관', built: false,
      site: 'https://www.gb.go.kr/lib/main.tc' },
    { key: 'cne',    region: '충남', name: '충청남도교육청 통합도서관', built: true,
      site: 'https://lib.cne.go.kr/api/srch/bookSearch.do?menuId=MNU_0000000000000031&searchTxt=' },
    { key: 'jge',    region: '광주', name: '전남광주통합특별시교육청 통합도서관 · 6곳', built: true,
      engine: 'jge',
      note: '중앙·금호·학생교육문화회관·송정다가치·최상준 등 6곳을 함께 찾아요.',
      site: 'https://lib.jge.go.kr/main/site/search/bookSearch.do?search_txt=' },
    { key: 'gn',     region: '서울', name: '강남구립도서관 · 14곳', built: true,
      engine: 'gn',
      note: '대치·역삼·논현·못골·청담 등 강남구립 도서관을 함께 찾아요.',
      site: 'https://library.gangnam.go.kr/intro/index.do' },
    { key: 'jungnang', region: '서울', name: '중랑구립도서관 · 6곳', built: true,
      engine: 'jungnang',
      note: '동네 작은도서관 소장본까지 함께 나와요.',
      site: 'https://jungnanglib.seoul.kr/intro/index.do' },
    { key: 'junggu', region: '서울', name: '중구립도서관 · 7곳', built: false,
      note: '누리집 인증서 문제로 서버가 대신 읽지 못해요. 아래 사이트에서 직접 확인해 주세요.',
      site: 'https://www.junggulib.or.kr/index.do' },
    { key: 'paju',   region: '경기', name: '파주시립도서관 · 18곳', built: true,
      engine: 'paju',
      note: '중앙·가람·교하·한울 등 파주시립 도서관을 함께 찾아요.',
      site: 'https://lib.paju.go.kr/jalib/index.do' },
    { key: 'gbelib', region: '경북', name: '경상북도교육청 통합도서관 · 25곳', built: true,
      engine: 'gbelib',
      note: '책마다 소장 상세를 한 번 더 받아 와서 조금 느릴 수 있어요. 고른 도서관에 없으면 다른 경북교육청 도서관 소장본이 나올 수 있어요.',
      site: 'https://www.gbelib.kr/gbelib/intro/totalSearch/index.do?menu_idx=150&search_text=' },
    { key: 'snlib', region: '경기', name: '성남시립도서관 · 18곳', built: true,
      engine: 'snlib', site: 'https://www.snlib.go.kr/intro/index.do' },
    { key: 'yongin', region: '경기', name: '용인시립도서관 · 19곳', built: true,
      engine: 'yongin', site: 'https://lib.yongin.go.kr/intro/index.do' },
    { key: 'goyang', region: '경기', name: '고양시립도서관 · 18곳', built: true,
      engine: 'goyang', site: 'https://www.goyanglib.or.kr/center/index.do' },
    { key: 'osan', region: '경기', name: '오산시립도서관 · 7곳', built: true,
      engine: 'osan', site: 'https://osanlibrary.go.kr/intro/index.do' },
    { key: 'pocheon', region: '경기', name: '포천시립도서관 · 7곳', built: true,
      engine: 'pocheon', site: 'https://lib.pocheon.go.kr/intro/index.do' },
    { key: 'gunpo', region: '경기', name: '군포시립도서관 · 시 전체', built: true,
      engine: 'gunpo',
      note: '중앙·산본·당동·대야·부곡·어린이도서관과 동네 작은도서관 소장본을 함께 찾아요.',
      site: 'https://www.gunpolib.go.kr/#/search/si?all=1%7Ck%7Ca%7C' },
    { key: 'yeoncheon', region: '경기', name: '연천군립도서관 · 2곳', built: false,
      note: '누리집이 서버 자동 조회를 막아 두어 앱에서 바로 찾지 못해요.',
      site: 'https://library.yeoncheon.go.kr/menu/10039/program/30005/searchResultList.do?searchType=SIMPLE&searchKey=TITLE&searchCategory=BOOK&viewType=LIST&searchPubFormCode=MO&currentPageNo=1&searchDisplay=20&searchManageCode=ALL&searchKeyword=' },
    { key: 'mapo', region: '서울', name: '마포구립도서관 · 6곳', built: true,
      engine: 'mapo', site: 'https://mplib.mapo.go.kr/mcl/index.do' },
    { key: 'yslib', region: '서울', name: '용산구립도서관 · 2곳', built: true,
      engine: 'yslib', site: 'https://www.yslibrary.or.kr/dream/index.do' },
    { key: 'sdm', region: '서울', name: '서대문구립도서관 · 3곳', built: false,
      note: '누리집이 서버 자동 조회를 막아 두어 앱에서 바로 찾지 못해요.',
      site: 'https://lib.sdm.or.kr/sdmlib/program/searchResultList.do?searchType=SIMPLE&searchCategory=BOOK&searchKey=TITLE&searchSort=KEY&searchOrder=DESC&searchRecordCount=20&searchBookClass=ALL&currentPageNo=1&viewStatus=TEXT&preSearchKey=TITLE&reSearchYn=N&searchLibraryArr=&searchRoom=&searchKeyword=' },
    { key: 'jeonbuk',  region: '전북', name: '전북특별자치도교육청 통합도서관', built: false,
      site: 'https://lib.jbe.go.kr/' },
    { key: 'chungbuk', region: '충북', name: '충청북도교육청도서관', built: false,
      site: 'https://lib.cbe.go.kr/srch/smart2.do?cmd=SEARCH&searchWrd=' },
    { key: 'gangwon',  region: '강원', name: '강원특별자치도교육청 통합도서관', built: false,
      site: 'https://lib.gwe.go.kr/' },
    { key: 'jeju',   region: '제주', name: '제주 공공도서관 · 도 전체', built: true,
      site: 'https://www.jeju.go.kr/lib/service/search/simple.htm?q=' }
  ];

  /* 전국 공공도서관 목록 (libraries-kr.js) ------------------------------------
     '도서관 찾기'는 이 목록을 검색해 보여 주고, ★로 즐겨찾기에 담습니다.
     배열 한 줄: [도서관명, 시도, 시군구, 홈페이지, 실시간엔진, 휴관일] */
  var KR_ROWS = (window.KR_LIBS && window.KR_LIBS.length) ? window.KR_LIBS : [];
  var KR_LIBS = [];
  var LIB_BY_KEY = {};

  (function indexLibraries() {
    var i;
    for (i = 0; i < LIBS.length; i++) LIB_BY_KEY[LIBS[i].key] = LIBS[i];
    for (i = 0; i < KR_ROWS.length; i++) {
      var row = KR_ROWS[i] || [];
      var nm = String(row[0] == null ? '' : row[0]).trim();
      if (!nm) continue;
      var engine = String(row[4] == null ? '' : row[4]).trim();
      var it = {
        key: 'k' + i,
        name: nm,
        region: String(row[1] == null ? '' : row[1]).trim(),
        sigungu: String(row[2] == null ? '' : row[2]).trim(),
        site: String(row[3] == null ? '' : row[3]).trim(),
        engine: engine,
        closed: String(row[5] == null ? '' : row[5]).trim(),
        built: !!engine,
        nw: true
      };
      KR_LIBS.push(it);
      LIB_BY_KEY[it.key] = it;
    }
  })();

  /* 서버(nw_library_list)가 알려 주는 실시간 조회 가능 목록.
     함수가 없으면 기본 목록만 씁니다. */
  var LIVE_FALLBACK = { seoul: 1, sen: 1, incheon: 1, goe: 1,
                        busan: 1, 'daegu-beomeo': 1, 'daegu-suseong': 1, jeju: 1, cne: 1, ulsan: 1,
                        jge: 1, gn: 1, jungnang: 1, paju: 1, gbelib: 1,
                        snlib: 1, yongin: 1, goyang: 1, osan: 1, pocheon: 1,
                        mapo: 1, yslib: 1,
                        gunpo: 1, pyxis: 1, yangju: 1, namyangju: 1, wonju: 1 };
  var serverLive = null;
  var serverLiveAsked = false;
  var liveDenied = {};

  function liveOk(engine) {
    if (!engine) return false;
    if (liveDenied[engine]) return false;
    if (serverLive) return !!serverLive[engine];
    if (LIVE_FALLBACK[engine]) return true;
    var head = String(engine).split(':')[0];
    return !!LIVE_FALLBACK[head];
  }

  function askServerLibraries() {
    if (serverLiveAsked || !isRemote()) return;
    serverLiveAsked = true;
    Promise.resolve()
      .then(function () { return rpc('nw_library_list', {}); })
      .then(function (res) {
        var map = {}, n = 0;
        if (Array.isArray(res)) {
          res.forEach(function (l) {
            if (l && l.key && l.built) { map[l.key] = 1; n += 1; }
          });
        }
        if (n) serverLive = map;
        if ($('libPicker') && !$('libPicker').hidden) renderLibPicker();
        if (state.libKey) { updateLibBar(); paintCardAvail(); }
      })
      .catch(function () { serverLive = null; });
  }

  /* ============================================================
     1. 작은 도구들
     ============================================================ */
  function $(id) { return document.getElementById(id); }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (e) { return fallback; }
  }

  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }

  var toastTimer = null;
  function toast(msg) {
    var t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  function esc(s) {
    return String(s).replace(/[&<>\"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function normKey(s) {
    return String(s || '').toLowerCase().replace(/[\s:·,.\-()\[\]]/g, '');
  }

  function isRemote() { return !!(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY); }
  function apiBase() { return String(CONFIG.SUPABASE_URL).replace(/\/+$/, ''); }

  function ApiError(status, body) {
    this.name = 'ApiError';
    this.status = status;
    this.body = body || '';
    this.message = 'HTTP ' + status + ' ' + this.body;
  }
  ApiError.prototype = Object.create(Error.prototype);

  function rpc(fn, body) {
    if (!isRemote()) return Promise.reject(new Error('no-server'));
    var ctrl = ('AbortController' in window) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 15000) : null;
    return fetch(apiBase() + '/rest/v1/rpc/' + fn, {
      method: 'POST',
      headers: {
        'apikey': CONFIG.SUPABASE_ANON_KEY,
        'Authorization': 'Bearer ' + CONFIG.SUPABASE_ANON_KEY,
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      },
      body: JSON.stringify(body || {}),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      return res.text().then(function (text) {
        if (timer) clearTimeout(timer);
        if (!res.ok) throw new ApiError(res.status, text);
        if (!text) return null;
        try { return JSON.parse(text); } catch (e) { return text; }
      });
    });
  }

  function isMissingFunction(err) {
    if (!err || err.name !== 'ApiError') return false;
    if (err.status === 404) return true;
    var b = String(err.body || '');
    return b.indexOf('PGRST202') >= 0 || b.indexOf('Could not find the function') >= 0;
  }

  function isUnknownLib(err) {
    if (!err || err.name !== 'ApiError') return false;
    return String(err.body || '').indexOf('아직 실시간 조회를 지원하지 않는 도서관') >= 0;
  }

  /* ============================================================
     2. 도서관 목록 도우미
     ============================================================ */
  function libInfo(key) { return LIB_BY_KEY[key] || null; }

  var AGG_HIDDEN = { 'daegu-beomeo': 1, 'daegu-suseong': 1 };

  function engineOf(info) {
    if (!info) return '';
    return String(info.engine || (info.nw ? '' : (info.built ? info.key : '')));
  }

  function libLive(info) { return liveOk(engineOf(info)); }

  /* 도서관 홈페이지 주소 — 라이브러리 데이터의 site(또는 url·homepage) 필드.
     주소가 없으면 네이버 검색으로 대신 연결합니다. */
  function libHomeUrl(info) {
    if (!info) return '';
    var u = String(info.site || info.url || info.homepage || '').trim();
    return /^https?:\/\//i.test(u) ? u : '';
  }
  function libSearchUrl(name) {
    return 'https://search.naver.com/search.naver?query=' + encodeURIComponent(String(name || '').trim() + ' 도서관');
  }
  function fillLibLink(a, name, url) {
    if (url) {
      a.href = url;
      a.textContent = '홈페이지 ↗';
      a.setAttribute('aria-label', name + ' 홈페이지 새 창으로 열기');
    } else {
      a.href = libSearchUrl(name);
      a.textContent = '도서관 검색 ↗';
      a.setAttribute('aria-label', name + ' 도서관 검색 새 창으로 열기');
    }
    return a;
  }

  function libRegions() {
    var order = ['서울', '부산', '인천', '대구', '대전', '광주', '울산', '세종',
      '경기', '경남', '경북', '충남', '전남', '전북', '충북', '강원', '제주'];
    var has = {};
    var i;
    for (i = 0; i < LIBS.length; i++) if (!AGG_HIDDEN[LIBS[i].key]) has[LIBS[i].region] = 1;
    for (i = 0; i < KR_LIBS.length; i++) has[KR_LIBS[i].region] = 1;
    var out = ['전체'];
    for (i = 0; i < order.length; i++) if (has[order[i]]) out.push(order[i]);
    return out;
  }

  function libRegionLabel(info) {
    if (!info) return '';
    if (info.nw) return info.region + (info.sigungu ? ' · ' + info.sigungu : '');
    return info.region;
  }

  /* 고른 도서관 이름을 정렬 기준으로 쓸지 — 통합 항목('… · 18곳')은 쓰지 않습니다 */
  function pickFilterName(info) {
    if (!info) return '';
    var nm = String(info.name || '').trim();
    if (!nm) return '';
    if (info.nw) return nm;
    if (info.key === 'daegu-beomeo' || info.key === 'daegu-suseong') return nm;
    return '';
  }

  /* ============================================================
     3. 휴관일 — 오늘(KST) 문을 닫는지 판단 + 배지
     ============================================================ */
  var WEEK_IX = { '일': 0, '월': 1, '화': 2, '수': 3, '목': 4, '금': 5, '토': 6 };
  var FIXED_HOLIDAYS = { '1-1': 1, '3-1': 1, '5-5': 1, '6-6': 1, '8-15': 1, '10-3': 1, '10-9': 1, '12-25': 1 };
  var LUNAR_HOLIDAYS = {
    2025: { seol: ['1-28', '1-29', '1-30'], chuseok: ['10-5', '10-6', '10-7'], buddha: ['5-5'] },
    2026: { seol: ['2-16', '2-17', '2-18'], chuseok: ['9-24', '9-25', '9-26'], buddha: ['5-24'] },
    2027: { seol: ['2-6', '2-7', '2-8'], chuseok: ['9-14', '9-15', '9-16'], buddha: ['5-13'] },
    2028: { seol: ['1-26', '1-27', '1-28'], chuseok: ['10-2', '10-3', '10-4'], buddha: ['5-2'] },
    2029: { seol: ['2-12', '2-13', '2-14'], chuseok: ['9-21', '9-22', '9-23'], buddha: ['5-20'] }
  };

  function kstToday() {
    var now = new Date();
    var t = new Date(now.getTime() + (now.getTimezoneOffset() * 60000) + 9 * 3600000);
    return { y: t.getFullYear(), m: t.getMonth() + 1, d: t.getDate(), w: t.getDay() };
  }

  function koreanHoliday(t) {
    var key = t.m + '-' + t.d;
    var y = LUNAR_HOLIDAYS[t.y];
    if (y) {
      if (y.seol.indexOf(key) >= 0) return 'seol';
      if (y.chuseok.indexOf(key) >= 0) return 'chuseok';
      if (y.buddha.indexOf(key) >= 0) return 'buddha';
    }
    if (FIXED_HOLIDAYS[key]) return 'fixed';
    return '';
  }

  function parseClosed(text) {
    var s = String(text || '').replace(/\s*·\s*/g, '·');
    var out = { weekly: [], nth: {}, holiday: false, holidaySun: false, seolChuseok: false, alwaysOpen: false, raw: s };
    if (!s) return out;
    if (s.indexOf('연중무휴') >= 0) { out.alwaysOpen = true; return out; }
    var m = s.match(/매주\s*([일월화수목금토](?:·[일월화수목금토])*)\s*요일/);
    if (m) {
      var ds = m[1].split('·');
      for (var i = 0; i < ds.length; i++) {
        if (WEEK_IX[ds[i]] !== undefined && out.weekly.indexOf(WEEK_IX[ds[i]]) < 0) out.weekly.push(WEEK_IX[ds[i]]);
      }
    }
    var re = /매월\s*((?:첫째|둘째|셋째|넷째|다섯째)(?:·(?:첫째|둘째|셋째|넷째|다섯째))*)\s*([일월화수목금토])\s*요일/g;
    var NUM = { '첫째': 1, '둘째': 2, '셋째': 3, '넷째': 4, '다섯째': 5 };
    var mm;
    while ((mm = re.exec(s)) !== null) {
      var w = WEEK_IX[mm[2]];
      if (w === undefined) continue;
      var arr = mm[1].split('·');
      for (var k = 0; k < arr.length; k++) {
        var n = NUM[arr[k]];
        if (!n) continue;
        if (!out.nth[w]) out.nth[w] = [];
        if (out.nth[w].indexOf(n) < 0) out.nth[w].push(n);
      }
    }
    if (s.indexOf('공휴일') >= 0) out.holiday = true;
    if (/공휴일\s*\(?\s*일요일\s*포함/.test(s)) out.holidaySun = true;
    if (s.indexOf('설·추석') >= 0 || s.indexOf('명절') >= 0) out.seolChuseok = true;
    return out;
  }

  function isLibraryClosedToday(closedText) {
    var p = parseClosed(closedText);
    if (!p.raw || p.alwaysOpen) return false;
    if (/임시|폐관/.test(p.raw)) return false;
    var t = kstToday();
    if (p.weekly.indexOf(t.w) >= 0) return true;
    if (p.nth[t.w] && p.nth[t.w].indexOf(Math.ceil(t.d / 7)) >= 0) return true;
    var h = koreanHoliday(t);
    if (p.seolChuseok && (h === 'seol' || h === 'chuseok')) return true;
    if (p.holiday && h) return true;
    if (p.holidaySun && t.w === 0) return true;
    return false;
  }

  function closedNoteText(text) {
    var s = String(text || '').trim();
    if (!s) return '';
    if (/^(임시|폐관)/.test(s)) return s;
    return '휴관: ' + s;
  }

  function closedBadgeNode() { return el('span', 'closed-badge', '오늘 휴관'); }

  function closedLineNode(info, cls) {
    var line = el('div', cls || 'lr-closed');
    var text = String((info && info.closed) || '').trim();
    if (!text) {
      line.className = (cls || 'lr-closed') + ' unknown';
      line.appendChild(document.createTextNode('휴관일 정보 없음'));
      return line;
    }
    line.appendChild(document.createTextNode(closedNoteText(text)));
    if (isLibraryClosedToday(text)) line.appendChild(closedBadgeNode());
    return line;
  }

  /* ============================================================
     4. 카드·책 정보
     ============================================================ */
  var cardEls = Array.prototype.slice.call(document.querySelectorAll('.card'));
  var BOOKS = {};
  cardEls.forEach(function (c) {
    var key = c.dataset.key;
    var tEl = c.querySelector('.title');
    var aEl = c.querySelector('.author');
    var img = c.querySelector('img.cover');
    BOOKS[key] = {
      key: key,
      title: tEl ? tEl.textContent.trim() : '',
      author: aEl ? aEl.textContent.trim() : '',
      cover: img ? img.getAttribute('src') : '',
      isbn: c.dataset.isbn || '',
      text: (tEl ? tEl.textContent.trim() : '') + ' ' + (aEl ? aEl.textContent.trim() : '')
    };
  });

  /* 내 서재 직접 추가 UI 요소 (동적으로 카드를 그리는 영역) */
  var customSection = document.getElementById('customSection');
  var customGrid = document.getElementById('customGrid');
  var customCount = document.getElementById('customCount');
  var customAddBtn = document.getElementById('customAddBtn');
  var customCardEls = [];

  /* ============================================================
     5. 상태
     ============================================================ */
  var state = {
    group: 'all', part: 'all', season: 'all', rec: false, q: '',
    shelfOnly: false, readOnly: false, availOnly: false,
    shelf: readShelf(),
    read: [],
    customBooks: readCustomBooks(),
    editingId: null,
    favs: readFavs(),
    libKey: readLibKey(),
    avail: readAvail(),
    lib: null, libSeq: 0,
    pickRegion: '전체', pickQuery: '',
    pendingLoanKey: null, pendingFilter: false,
    availRunSeq: 0, availRunning: false
  };
  state.customBooks.forEach(registerCustomBook);
  state.read = readRead();   // 직접 추가한 책(registerCustomBook)까지 BOOKS에 올라온 뒤 읽습니다

  function readShelf() {
    var v = readJSON(KEYS.shelf, []);
    if (!Array.isArray(v)) return [];
    return v.filter(function (k) { return typeof k === 'string' && !!BOOKS[k] && !BOOKS[k].custom; });
  }
  function writeShelf() { writeJSON(KEYS.shelf, state.shelf.slice(0, 300)); }

  /* ✅ 읽음 — mb.v1.read (이 기기에만 저장). 기본 337권 data-key + 직접 추가한 책 key('custom:…') */
  function readRead() {
    var v = readJSON(KEYS.read, []);
    if (!Array.isArray(v)) return [];
    var out = [], seen = {};
    v.forEach(function (k) {
      if (typeof k === 'string' && BOOKS[k] && !seen[k]) { seen[k] = 1; out.push(k); }
    });
    return out;
  }
  function writeRead() { writeJSON(KEYS.read, state.read.slice(0, 1000)); }

  /* 내 서재에 직접 추가한 책 — mb.v1.customBooks (이 기기에만 저장) */
  function readCustomBooks() {
    var v = readJSON(KEYS.customBooks, []);
    if (!Array.isArray(v)) return [];
    var out = [], seen = {};
    v.forEach(function (raw) {
      if (!raw || typeof raw !== 'object') return;
      var id = cleanField(raw.id, 40).replace(/[^a-zA-Z0-9_-]/g, '');
      var title = cleanField(raw.title, 120);
      if (!id || !title || seen[id]) return;
      seen[id] = 1;
      out.push({
        id: id, key: 'custom:' + id,
        title: title,
        author: cleanField(raw.author, 80),
        publisher: cleanField(raw.publisher, 80),
        isbn: cleanIsbn(raw.isbn),
        year: cleanYear(raw.year),
        memo: cleanField(raw.memo, 140),
        cover: cleanCoverUrl(raw.cover),
        coverCheckedAt: Number(raw.coverCheckedAt) || 0,
        addedAt: Number(raw.addedAt) || 0,
        updatedAt: Number(raw.updatedAt) || Number(raw.addedAt) || 0
      });
    });
    return out.slice(0, 100);
  }

  function readFavs() {
    var v = readJSON(KEYS.libFavs, []);
    if (!Array.isArray(v)) return [];
    return v.filter(function (k) { return !!libInfo(k); });
  }
  function writeFavs() { writeJSON(KEYS.libFavs, state.favs.slice(0, 8)); }

  function readLibKey() {
    try {
      var v = localStorage.getItem(KEYS.lib);
      if (!v) return null;
      var k = JSON.parse(v);
      return (typeof k === 'string' && libInfo(k)) ? k : null;
    } catch (e) { return null; }
  }

  function readAvail() {
    var v = readJSON(KEYS.avail, {});
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    var now = Date.now(), out = {};
    Object.keys(v).forEach(function (lk) {
      var m = v[lk];
      if (!m || typeof m !== 'object') return;
      var o = {};
      Object.keys(m).forEach(function (bk) {
        var e = m[bk];
        if (e && typeof e === 'object' && e.t && now - e.t < AVAIL_TTL) o[bk] = e;
      });
      if (Object.keys(o).length) out[lk] = o;
    });
    return out;
  }
  function saveAvail() {
    var out = {};
    if (state.libKey && state.avail[state.libKey]) out[state.libKey] = state.avail[state.libKey];
    writeJSON(KEYS.avail, out);
  }
  function getAvail(bookKey) {
    var m = state.avail[state.libKey];
    if (!m) return null;
    var e = m[bookKey];
    if (!e) return null;
    if (e.t && Date.now() - e.t > AVAIL_TTL) { delete m[bookKey]; return null; }
    return e;
  }
  function putAvail(libKey, bookKey, a, n, err) {
    if (!libKey || !bookKey) return;
    var m = state.avail[libKey] || (state.avail[libKey] = {});
    m[bookKey] = err ? { err: 1, t: Date.now() } : { a: a, n: n, t: Date.now() };
  }

  /* ============================================================
     6. 원래 UI 필터 (탭·PART·시즌·⭐·검색) + 내 서재·대출가능 필터
     ============================================================ */
  var sections = Array.prototype.slice.call(document.querySelectorAll('section.part'));
  var dividers = Array.prototype.slice.call(document.querySelectorAll('.subject-divider[data-divider]'));
  var tabs = Array.prototype.slice.call(document.querySelectorAll('.subject-tab'));
  var toolbar = document.querySelector('.toolbar');
  var chipBtns = Array.prototype.slice.call(document.querySelectorAll('.chip[data-part]'));
  var chipGroups = Array.prototype.slice.call(document.querySelectorAll('.chip-group[data-group]'));
  var seasonChips = Array.prototype.slice.call(document.querySelectorAll('.chip[data-season]'));
  var seasonGroups = Array.prototype.slice.call(document.querySelectorAll('.chip-group[data-season-group]'));
  var recBlocks = Array.prototype.slice.call(document.querySelectorAll('[data-rec-block]'));
  var exclBlocks = Array.prototype.slice.call(document.querySelectorAll('[data-excl-block]'));
  var recToggle = document.getElementById('recToggle');
  var recToggleN = document.getElementById('recToggleN');
  var searchInput = document.getElementById('searchInput');
  var resultCount = document.getElementById('resultCount');
  var emptyMsg = document.getElementById('emptyMsg');
  var emptyTitle = document.getElementById('emptyTitle');
  var emptyDesc = document.getElementById('emptyDesc');
  var recSumMain = document.getElementById('recSumMain');
  var recSumSub = document.getElementById('recSumSub');
  var exclSumSub = document.getElementById('exclSumSub');
  var exclPanel = document.getElementById('exclPanel');
  var recPanel = document.getElementById('recPanel');
  var srcCards = Array.prototype.slice.call(document.querySelectorAll('.src-card[data-goto]'));
  var mainEl = document.querySelector('main');
  var META = window.__MB_META || {};

  function tokens(q) { return q.split(/\s+/).filter(function (t) { return t.length > 0; }); }

  function passesBase(c, toks) {
    var groupOk = state.group === 'all' || c.dataset.group === state.group;
    var partOk = state.part === 'all' || c.dataset.partKey === state.part
      || !!(c.dataset.parts && (' ' + c.dataset.parts + ' ').indexOf(' ' + state.part + ' ') >= 0);
    var recOk = !state.rec || c.dataset.rec === '1';
    var seasonOk = state.season === 'all' || c.dataset.season === state.season;
    var shelfOk = !state.shelfOnly || state.shelf.indexOf(c.dataset.key) >= 0;
    var readOk = !state.readOnly || state.read.indexOf(c.dataset.key) >= 0;
    var qOk = true;
    if (toks.length) {
      var blob = c.dataset.search || '';
      for (var i = 0; i < toks.length; i++) { if (blob.indexOf(toks[i]) === -1) { qOk = false; break; } }
    }
    return groupOk && partOk && seasonOk && recOk && shelfOk && readOk && qOk;
  }

  function passesAvail(c) {
    if (!state.availOnly) return true;
    var e = getAvail(c.dataset.key);
    if (!e || e.err) return true;       // 아직 확인 전인 책은 일단 보여 줍니다
    return e.a > 0;
  }

  function selectGroup(g) {
    tabs.forEach(function (x) {
      var on = x.dataset.group === g;
      x.classList.toggle('active', on);
      x.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) scrollTabIntoView(x);
    });
    state.group = g;
    state.part = 'all';
    state.season = 'all';
  }

  /* 모바일 가로 스크롤 탭 바에서 고른 탭이 가운데 보이도록 (페이지 세로 스크롤은 건드리지 않음) */
  function scrollTabIntoView(tabEl) {
    var bar = tabEl && tabEl.parentElement;
    if (!bar || bar.scrollWidth <= bar.clientWidth + 2) return;
    var target = tabEl.offsetLeft - (bar.clientWidth - tabEl.offsetWidth) / 2;
    target = Math.max(0, Math.min(target, bar.scrollWidth - bar.clientWidth));
    if (bar.scrollTo) { try { bar.scrollTo({ left: target, behavior: 'smooth' }); return; } catch (e) { } }
    bar.scrollLeft = target;
  }

  function apply() {
    var q = state.q.trim().toLowerCase();
    var toks = tokens(q);
    var shown = 0;
    cardEls.forEach(function (c) {
      var ok = passesBase(c, toks) && passesAvail(c);
      c.classList.toggle('hidden', !ok);
      if (ok) shown++;
    });
    shown += applyCustom(toks);   // 직접 추가한 책은 '❤️ 내 서재' 보기에서만
    if (customAddBtn) customAddBtn.hidden = !state.shelfOnly;

    sections.forEach(function (s) {
      var any = s.querySelector('.card:not(.hidden)');
      s.classList.toggle('hidden', !any);
    });

    dividers.forEach(function (d) {
      var grp = d.dataset.divider;
      var any = false;
      for (var i = 0; i < cardEls.length; i++) {
        if (!cardEls[i].classList.contains('hidden') && cardEls[i].dataset.group === grp) { any = true; break; }
      }
      d.classList.toggle('hidden', !any);
    });

    chipGroups.forEach(function (g) {
      if (g.hasAttribute('data-season-group')) return;
      // 물꼬방 주제 칩은 물꼬방 탭에서만 (전체 탭의 칩 줄이 길어지지 않도록)
      var only = g.hasAttribute('data-only-group');
      var show = only ? (state.group === g.dataset.group) : (state.group === 'all' || state.group === g.dataset.group);
      g.classList.toggle('hidden', !show);
    });
    seasonGroups.forEach(function (g) {
      g.classList.toggle('hidden', state.group !== 'chk');
    });
    seasonChips.forEach(function (ch) {
      var active = ch.dataset.season === state.season;
      ch.classList.toggle('active', active);
      ch.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    chipBtns.forEach(function (ch) {
      var p = ch.dataset.part;
      var visible = p === 'all' || state.group === 'all' || p.indexOf(state.group + '-') === 0;
      ch.classList.toggle('hidden', !visible);
      var active = p === state.part;
      ch.classList.toggle('active', active);
      ch.setAttribute('aria-pressed', active ? 'true' : 'false');
    });

    recBlocks.forEach(function (b) {
      b.classList.toggle('hidden', !(state.group === 'all' || state.group === b.dataset.recBlock));
    });
    exclBlocks.forEach(function (b) {
      b.classList.toggle('hidden', !(state.group === 'all' || state.group === b.dataset.exclBlock));
    });
    exclPanel.classList.toggle('hidden', state.shelfOnly || state.readOnly || state.group === 'm100' || state.group === 'chk' || state.group === 'mulk');
    // '❤️ 내 서재'·'✅ 읽음' 보기에서는 추천 요약·제외 메모 박스를 숨겨 목록이 바로 보이게 합니다
    if (recPanel) recPanel.classList.toggle('hidden', state.shelfOnly || state.readOnly || state.group === 'mulk');
    if (recToggle) recToggle.classList.toggle('hidden', state.group === 'mulk');
    document.body.classList.toggle('read-view', state.readOnly);
    toolbar.classList.toggle('subject-mode', state.group !== 'all');

    var m = META[state.group] || { rec: 0, intro: 0, chall: 0, excl: '' };
    var suffix = '';
    if (state.rec) suffix += ' · 중학생 추천';
    if (state.season !== 'all') suffix += ' · 2026 ' + (state.season === 'winter' ? '겨울' : '여름') + ' 책따세';
    if (state.shelfOnly) suffix += ' · 내 서재';
    if (state.readOnly) suffix += ' · 읽음';
    if (state.availOnly) {
      var li = libInfo(state.libKey);
      suffix += ' · ' + esc(li ? li.name : '') + ' 대출가능';
    }
    if (q) suffix += ' · “' + esc(state.q.trim()) + '” 검색';
    resultCount.innerHTML = '<b>' + shown + '</b>권 표시 중' + suffix;

    if (shown === 0) {
      if (state.readOnly && readTotal() === 0) {
        emptyTitle.textContent = '아직 읽음 표시한 책이 없어요';
        emptyDesc.textContent = '책 카드 아래 ‘✅ 읽음’ 버튼을 누르면 읽은 책으로 표시되고, 여기에 모아 볼 수 있어요.';
      } else if (state.shelfOnly && shelfTotal() === 0) {
        emptyTitle.textContent = '내 서재가 비어 있어요';
        emptyDesc.textContent = '책 카드 아래 ‘♥ 내 서재 담기’를 누르거나 ‘+ 책 직접 추가’로 보고 싶은 책을 담아 보세요.';
      } else if (state.readOnly) {
        emptyTitle.textContent = '조건에 맞는 읽은 책이 없습니다';
        emptyDesc.textContent = '검색어나 필터를 바꿔 보세요.';
      } else if (state.availOnly && !state.shelfOnly) {
        emptyTitle.textContent = '이 도서관에서 지금 빌릴 수 있는 책이 없어요';
        emptyDesc.textContent = '다른 도서관을 골라 보거나 ‘도서관 대출 가능만 보기’를 꺼 보세요.';
      } else if (state.shelfOnly) {
        emptyTitle.textContent = '조건에 맞는 내 서재 책이 없습니다';
        emptyDesc.textContent = '검색어나 필터를 바꿔 보세요.';
      } else {
        emptyTitle.textContent = '조건에 맞는 책이 없습니다';
        emptyDesc.textContent = '검색어나 필터를 바꿔 보세요.';
      }
    } else {
      emptyTitle.textContent = '조건에 맞는 책이 없습니다';
      emptyDesc.textContent = '검색어나 필터를 바꿔 보세요.';
    }
    emptyMsg.classList.toggle('show', shown === 0);

    recToggle.setAttribute('aria-pressed', state.rec ? 'true' : 'false');
    recToggleN.textContent = m.rec;
    recSumMain.textContent = m.rec + '권';
    recSumSub.textContent = '입문 ' + m.intro + ' · 도전 ' + m.chall + ' · 눌러서 펼치기';
    exclSumSub.textContent = m.excl + ' · 눌러서 펼치기';

    var st = $('shelfToggle'), at = $('libAvailToggle'), rt = $('readToggle');
    if (st) { st.setAttribute('aria-pressed', state.shelfOnly ? 'true' : 'false'); }
    if (at) { at.setAttribute('aria-pressed', state.availOnly ? 'true' : 'false'); }
    if (rt) { rt.setAttribute('aria-pressed', state.readOnly ? 'true' : 'false'); }
  }

  /* ============================================================
     7. 내 서재 (찜) — mb.v1.shelf
     ============================================================ */
  function shelfTotal() { return state.shelf.length + state.customBooks.length; }

  function paintShelf() {
    $('shelfCount').textContent = String(shelfTotal());
    cardEls.forEach(function (c) {
      var k = c.dataset.key;
      var btn = c.querySelector('.cact.shelf');
      if (!btn) return;
      var on = state.shelf.indexOf(k) >= 0;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      var ico = btn.querySelector('.cact-ico'), txt = btn.querySelector('.cact-txt');
      if (ico) ico.textContent = on ? '♥' : '♡';
      if (txt) txt.textContent = on ? '내 서재 담김' : '내 서재 담기';
      var title = BOOKS[k] ? BOOKS[k].title : '';
      btn.setAttribute('aria-label', '『' + title + '』 ' + (on ? '내 서재에서 빼기' : '내 서재 담기'));
    });
  }

  function toggleShelf(key) {
    if (!BOOKS[key]) return;
    var i = state.shelf.indexOf(key);
    if (i >= 0) state.shelf.splice(i, 1);
    else state.shelf.push(key);
    writeShelf();
    paintShelf();
    apply();
    toast(i >= 0 ? '내 서재에서 뺐어요' : '내 서재에 담았어요 (' + shelfTotal() + '권)');
  }

  /* ============================================================
     7-A. ✅ 읽음 — mb.v1.read
       · 카드의 ✅ 읽음 버튼을 누르면 바로 표시, 다시 누르면 바로 해제.
       · 읽은 카드는 표지·제목이 흐려지고 표지 위에 ✅ 읽음 배지가 선명하게 붙습니다.
       · '✅ 읽음' 보기에서는 흐림을 풀고 읽은 책만 모아 보여 줍니다.
     ============================================================ */
  function readTotal() {
    var n = 0;
    for (var i = 0; i < state.read.length; i++) if (BOOKS[state.read[i]]) n++;
    return n;
  }

  function paintRead() {
    var rc = $('readCount');
    if (rc) rc.textContent = String(readTotal());
    cardEls.forEach(function (c) {
      var k = c.dataset.key;
      var on = state.read.indexOf(k) >= 0;
      c.classList.toggle('is-read', on);
      var btn = c.querySelector('.cact.read');
      if (!btn) return;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      var title = BOOKS[k] ? BOOKS[k].title : '';
      btn.setAttribute('aria-label', '『' + title + '』 ' + (on ? '읽음 해제' : '읽음 표시'));
    });
    customCardEls.forEach(function (item) {
      var k = item.book.key;
      var on = state.read.indexOf(k) >= 0;
      item.el.classList.toggle('is-read', on);
      var btn = item.el.querySelector('.cact.read');
      if (!btn) return;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.setAttribute('aria-label', '『' + item.book.title + '』 ' + (on ? '읽음 해제' : '읽음 표시'));
    });
  }

  function toggleRead(key) {
    if (!BOOKS[key]) return;
    var i = state.read.indexOf(key);
    if (i >= 0) state.read.splice(i, 1);
    else state.read.push(key);
    writeRead();
    paintRead();
    apply();
    toast(i >= 0 ? '읽음 표시를 해제했어요' : '✅ 읽음으로 표시했어요 (' + readTotal() + '권)');
  }

  /* ============================================================
     7-B. 내 서재 직접 추가한 책 — mb.v1.customBooks
        · '❤️ 내 서재' 보기에서만 기존 찜한 책들과 함께 보입니다.
        · 공식 256권 집계·탭·통계 6개는 그대로 두고 이 기기에만 저장합니다.
     ============================================================ */
  var resolvedIsbnTitles = {};

  function cleanField(v, max) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  }
  function cleanIsbn(v) {
    return cleanField(v, 24).replace(/[^0-9Xx-]/g, '').toUpperCase().slice(0, 17);
  }
  function isbnDigits(s) {
    return String(s || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  }
  function validIsbn(s) {
    var d = isbnDigits(s);
    return d.length === 10 || d.length === 13;
  }

  /* ---- 직접 추가한 책: 실제 책 표지 자동 찾기 --------------------------------
     같은 서버의 알라딘 공개 검색 함수(nw_search_books_start / nw_search_books_result)로
     표지를 찾습니다. ISBN이 있으면 ISBN 먼저, 없으면 제목(+저자)으로 찾고,
     결과가 없거나 그림 로드에 실패하면 타이포 미니 커버를 그대로 둡니다. */
  var coverLookups = {};        // 지금 표지를 찾고 있는 책 key
  var coverBackfillOn = false;  // 내 서재를 열 때 밀린 표지 찾기 진행 중

  function cleanCoverUrl(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s || s.length > 320) return '';
    if (!/^https?:\/\//i.test(s)) return '';
    return s.replace(/^http:\/\//i, 'https://');
  }
  function normCoverTitle(s) {
    return String(s || '').toLowerCase().replace(/[\s:·,.~!?'"“”‘’()\[\]{}<>《》『』「」\-_/\\]/g, '');
  }
  function normCoverAuthor(s) {
    return String(s || '').toLowerCase().replace(/[\s:·,.~()\[\]\-]/g, '');
  }
  var COVER_NONBOOK_RE = /(세트|달력|다이어리|플래너|필사|키링|메모지|스티커|퍼즐|포스터|굿즈|엽서|자수|파우치|머그|텀블러|문구)/;

  function scoreCoverItem(b, it, fromIsbn) {
    if (!it || typeof it !== 'object' || !cleanCoverUrl(it.cover)) return -1e9;
    var ct = normCoverTitle(it.title), ca = normCoverAuthor(it.author);
    var wantT = normCoverTitle(b.title), wantA = normCoverAuthor(b.author);
    var score;
    if (fromIsbn) {
      score = 200;   // ISBN으로 찾은 결과는 그 판(edition)이 맞으므로 그대로 씁니다
    } else {
      if (!wantT || !ct) return -1e9;
      if (ct === wantT) score = 100;
      else if (ct.indexOf(wantT) >= 0 || wantT.indexOf(ct) >= 0) {
        score = 55 + Math.round(30 * Math.min(ct.length, wantT.length) / Math.max(ct.length, wantT.length));
      } else return -1e9;
    }
    if (wantA && ca) {
      if (ca.indexOf(wantA) >= 0 || wantA.indexOf(ca) >= 0) score += 35;
      else score -= 15;
    }
    if (COVER_NONBOOK_RE.test(String(it.title || ''))) score -= 30;
    return score;
  }
  function pickCoverItem(b, items, fromIsbn) {
    var best = null, bestScore = -1e9;
    (items || []).forEach(function (it) {
      var sc = scoreCoverItem(b, it, fromIsbn);
      if (sc > bestScore) { bestScore = sc; best = it; }
    });
    if (!best || bestScore < (fromIsbn ? 100 : 40)) return null;
    return { cover: cleanCoverUrl(best.cover), title: cleanField(best.title, 120), author: cleanField(best.author, 80) };
  }

  function aladinSearch(q) {
    return new Promise(function (resolve) {
      var query = cleanField(q, 120);
      if (!query || !isRemote()) { resolve([]); return; }
      var done = false, started = Date.now();
      function finish(items) {
        if (done) return;
        done = true;
        resolve(Array.isArray(items) ? items : []);
      }
      rpc('nw_search_books_start', { p_q: query }).then(function (res) {
        if (res && res.done) { finish(res.items || []); return; }
        var rid = res && res.request_id;
        if (!rid) { finish([]); return; }
        var tries = 0;
        (function poll() {
          if (done) return;
          if (tries >= 12 || Date.now() - started > 15000) { finish([]); return; }
          tries += 1;
          setTimeout(function () {
            if (done) return;
            rpc('nw_search_books_result', { p_request_id: rid, p_q: query }).then(function (rr) {
              if (rr && rr.done) { finish(rr.items || []); return; }
              poll();
            }).catch(function () { finish([]); });
          }, 800);
        })();
      }).catch(function () { finish([]); });
    });
  }

  /* ============================================================
     7-C. '+ 책 직접 추가' — 알라딘 검색으로 여러 판본 고르기
        · 제목 옆 '🔍 검색' 또는 제목 입력창 Enter → 알라딘 공개 검색 결과(최대 12권)를
          시트 안 후보 목록으로 보여 주고, 고른 판본의 표지·제목·저자·ISBN을 채웁니다.
        · 알라딘 공개 함수(nw_search_books_*)는 제목·저자·출간연도·표지만 돌려주고
          출판사·ISBN은 주지 않습니다. 표지 파일 이름이 ISBN인 판본은 ISBN-13을 만들어 씁니다.
     ============================================================ */
  var BOOK_SEARCH_LIMIT = 12;
  var bookSearch = { seq: 0, query: '', items: [] };
  var bookPick = null;   // 검색 후보에서 고른 책 { title, author, publisher, isbn, year, cover, key }

  function cleanYear(v) {
    return String(v == null ? '' : v).replace(/[^0-9]/g, '').slice(0, 4);
  }
  /* ISBN-10 → ISBN-13 (검증 숫자 포함). ISBN-10이 아니면 빈 문자열. */
  function isbn13From10(s) {
    var d = isbnDigits(s);
    if (d.length !== 10) return '';
    var sum = 0, i;
    for (i = 0; i < 9; i++) sum += (10 - i) * Number(d.charAt(i));
    var last = d.charAt(9) === 'X' ? 10 : Number(d.charAt(9));
    if ((sum + last) % 11 !== 0) return '';
    var body = '978' + d.slice(0, 9);
    var s13 = 0;
    for (i = 0; i < 12; i++) s13 += Number(body.charAt(i)) * (i % 2 === 0 ? 1 : 3);
    return body + String((10 - (s13 % 10)) % 10);
  }
  /* 알라딘 표지 파일 이름이 ISBN인 경우(예: .../cover200/8954603092_3.jpg) → ISBN-13 */
  function isbnFromAladinCover(cover) {
    var s = String(cover || '');
    var m = /\/cover\d+\/(97[89]\d{10})(?:_\d+)?\.jpg/i.exec(s);
    if (m) {
      var d13 = m[1], sum = 0, i;
      for (i = 0; i < 12; i++) sum += Number(d13.charAt(i)) * (i % 2 === 0 ? 1 : 3);
      return ((10 - (sum % 10)) % 10) === Number(d13.charAt(12)) ? d13 : '';
    }
    m = /\/cover\d+\/(\d{9}[\dXx])(?:_\d+)?\.jpg/.exec(s);
    return m ? isbn13From10(m[1]) : '';
  }
  function makeBookCandidate(it) {
    var title = cleanField(it && it.title, 120);
    var author = cleanField(it && it.author, 80);
    var cover = cleanCoverUrl(it && it.cover);
    var isbn = cleanIsbn(it && it.isbn) || isbnFromAladinCover(cover);
    var year = cleanYear(it && it.year);
    var publisher = cleanField(it && it.publisher, 80);
    return {
      title: title, author: author, publisher: publisher, isbn: isbn, year: year, cover: cover,
      rawTitle: String((it && it.title) || ''),
      key: cover || ('t:' + normCoverTitle(title) + '|' + year + '|' + isbn)
    };
  }
  /* 검색어와 가까운 제목을 먼저, 달력·필사·세트 같은 비도서는 걸러 냅니다(책이 하나도 없으면 그대로). */
  function rankBookCandidates(items, query) {
    var qk = normCoverTitle(query);
    var out = [], seen = {}, i;
    for (i = 0; i < (items || []).length; i++) {
      var c = makeBookCandidate(items[i]);
      if (!c.title || seen[c.key]) continue;
      seen[c.key] = 1;
      var tk = normCoverTitle(c.title);
      c.score = !qk ? 0 : (tk === qk ? 100 : (tk.indexOf(qk) === 0 ? 60 : (tk.indexOf(qk) > 0 ? 30 : 0)));
      c.idx = i;
      c.nonbook = COVER_NONBOOK_RE.test(c.rawTitle) ? 1 : 0;
      out.push(c);
    }
    out.sort(function (a, b) { return (b.score - a.score) || (a.nonbook - b.nonbook) || (a.idx - b.idx); });
    var books = out.filter(function (x) { return !x.nonbook; });
    return (books.length ? books : out).slice(0, BOOK_SEARCH_LIMIT);
  }

  function isCustomDup(c) {
    var cd = isbnDigits(c.isbn);
    for (var i = 0; i < state.customBooks.length; i++) {
      var b = state.customBooks[i];
      var bd = isbnDigits(b.isbn), bc = cleanCoverUrl(b.cover);
      if (cd && bd && cd === bd) return true;
      if (c.cover && bc && c.cover === bc) return true;
      if (!cd && !bd && normCoverTitle(b.title) === normCoverTitle(c.title)
          && normCoverAuthor(b.author || '') === normCoverAuthor(c.author || '')) {
        if (!c.cover || !bc || c.cover === bc) return true;
      }
    }
    return false;
  }

  function applyBookPickToPreview(c) {
    var box = $('bfSelected');
    if (!box) return;
    if (!c) { box.hidden = true; return; }
    if ($('bfSelTitle')) $('bfSelTitle').textContent = c.title;
    if ($('bfSelMeta')) $('bfSelMeta').textContent = [c.author, c.year, c.isbn ? 'ISBN ' + c.isbn : ''].filter(Boolean).join(' · ');
    var img = $('bfSelCover');
    if (img) {
      if (c.cover) {
        img.onerror = function () { img.hidden = true; };
        img.src = c.cover;
        img.hidden = false;
      } else if (img.parentNode) {
        img.removeAttribute('src');
        img.hidden = true;
      }
    }
    box.hidden = false;
  }

  function paintBookPickState() {
    var items = document.querySelectorAll('#bfList .bf-item');
    for (var i = 0; i < items.length; i++) {
      var on = !!(bookPick && items[i].getAttribute('data-key') === bookPick.key);
      items[i].setAttribute('aria-pressed', on ? 'true' : 'false');
      var pk = items[i].querySelector('.bf-pick');
      if (pk) { pk.textContent = on ? '✓ 선택됨' : '선택'; pk.classList.toggle('on', on); }
    }
  }

  function renderBookResults(list, msg, kind) {
    var box = $('bfResults'), ul = $('bfList'), cnt = $('bfResultsCount');
    if (!box || !ul) return;
    box.hidden = false;
    ul.innerHTML = '';
    if (cnt) cnt.textContent = msg || '';
    if (kind === 'status' || !list || !list.length) {
      var st = el('li', 'bf-status' + (kind === 'warn' ? ' warn' : ''), msg || '');
      ul.appendChild(st);
      return;
    }
    list.forEach(function (c) {
      var li = el('li', 'bf-li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bf-item';
      btn.setAttribute('data-key', c.key);
      btn.setAttribute('data-isbn', c.isbn || '');
      btn.setAttribute('data-year', c.year || '');
      btn.setAttribute('data-cover', c.cover || '');
      btn.setAttribute('aria-pressed', 'false');
      var th = el('span', 'bf-thumb');
      if (c.cover) {
        var img = document.createElement('img');
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        img.setAttribute('referrerpolicy', 'no-referrer');
        img.addEventListener('error', function () { if (img.parentNode) img.parentNode.removeChild(img); });
        img.src = c.cover;
        th.appendChild(img);
      } else {
        th.appendChild(document.createTextNode('📘'));
      }
      btn.appendChild(th);
      var info = el('span', 'bf-info');
      var nm = el('span', 'bf-name');
      nm.appendChild(document.createTextNode(c.title));
      if (isCustomDup(c)) nm.appendChild(el('span', 'bf-flag', '이미 담김'));
      info.appendChild(nm);
      var metaTxt = [c.author, c.year].filter(Boolean).join(' · ');
      if (metaTxt) info.appendChild(el('span', 'bf-meta', metaTxt));
      var subTxt = [c.publisher, c.isbn ? 'ISBN ' + c.isbn : ''].filter(Boolean).join(' · ');
      if (subTxt) info.appendChild(el('span', 'bf-isbn', subTxt));
      btn.appendChild(info);
      btn.appendChild(el('span', 'bf-pick', '선택'));
      btn.addEventListener('click', function () { selectBookCandidate(c); });
      li.appendChild(btn);
      ul.appendChild(li);
    });
    paintBookPickState();
  }

  function selectBookCandidate(c) {
    if (!c) return;
    bookPick = c;
    $('bfTitle').value = c.title;
    $('bfAuthor').value = c.author || '';
    $('bfPublisher').value = c.publisher || '';
    $('bfIsbn').value = c.isbn || '';
    showBookErr('');
    applyBookPickToPreview(c);
    paintBookPickState();
    toast('선택됐어요 · 저장을 눌러 담아주세요');
    var sheet = $('bookSheet'), body = sheet ? sheet.querySelector('.sheet-body') : null;
    if (body && body.scrollTop > 0 && body.scrollTo) { try { body.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) { body.scrollTop = 0; } }
  }

  function clearBookPick() {
    if (!bookPick) return;
    bookPick = null;
    applyBookPickToPreview(null);
    paintBookPickState();
  }

  /* 고른 책 그대로일 때만 pick을 씁니다. 제목·저자·출판사·ISBN을 손으로 고치면 pick을 풀어요. */
  function activeBookPick() {
    if (!bookPick) return null;
    if (cleanField($('bfTitle').value, 120) !== bookPick.title) return null;
    if (cleanField($('bfAuthor').value, 80) !== (bookPick.author || '')) return null;
    if (cleanField($('bfPublisher').value, 80) !== (bookPick.publisher || '')) return null;
    if (cleanIsbn($('bfIsbn').value) !== (bookPick.isbn || '')) return null;
    return bookPick;
  }
  function onBookFieldEdit() {
    if (bookPick && !activeBookPick()) clearBookPick();
    if ($('bfErr') && !$('bfErr').hidden && $('bfTitle') && cleanField($('bfTitle').value, 120)) showBookErr('');
  }

  function resetBookSearch() {
    bookSearch.seq += 1;
    bookSearch.query = '';
    bookSearch.items = [];
    bookPick = null;
    if ($('bfResults')) $('bfResults').hidden = true;
    if ($('bfList')) $('bfList').innerHTML = '';
    if ($('bfResultsCount')) $('bfResultsCount').textContent = '';
    applyBookPickToPreview(null);
    setBookSearchBusy(false);
  }

  function setBookSearchBusy(on) {
    var btn = $('bfSearchBtn');
    if (!btn) return;
    btn.disabled = !!on;
    btn.classList.toggle('loading', !!on);
    btn.textContent = on ? '검색 중…' : '🔍 검색';
  }

  function runBookSearch() {
    var q = cleanField($('bfTitle').value, 120);
    if (!q) {
      showBookErr('검색할 책 제목을 입력해 주세요.');
      try { $('bfTitle').focus(); } catch (e) {}
      return;
    }
    showBookErr('');
    clearBookPick();
    var seq = ++bookSearch.seq;
    bookSearch.query = q;
    bookSearch.items = [];
    setBookSearchBusy(true);
    renderBookResults([], '알라딘에서 책을 찾고 있어요…', 'status');
    if (!isRemote()) {
      setBookSearchBusy(false);
      renderBookResults([], '검색 서버를 사용할 수 없어요. 제목만 쓰고 저장해 주세요.', 'warn');
      return;
    }
    aladinSearch(q).then(function (items) {
      if (seq !== bookSearch.seq) return;
      setBookSearchBusy(false);
      var list = rankBookCandidates(items || [], q);
      bookSearch.items = list;
      if (!list.length) {
        renderBookResults([], '검색 결과가 없거나 서버 응답이 늦었어요. 제목만 쓰고 저장하거나 다른 제목으로 다시 검색해 보세요.', 'warn');
        return;
      }
      renderBookResults(list, list.length + '권 찾았어요 · 담을 판본을 골라 주세요', 'list');
    });
  }

  /* ISBN → 제목+저자 → 제목 순서로 물어보고, 처음으로 잘 맞는 책의 표지 URL을 돌려줍니다. */
  function findCustomCover(b) {
    return new Promise(function (resolve) {
      if (!b || !isRemote()) { resolve(null); return; }
      var isbn = isbnDigits(b.isbn);
      var title = cleanField(b.title, 120), author = cleanField(b.author, 80);
      var queries = [];
      if (validIsbn(isbn)) queries.push({ q: isbn, isbn: true });
      if (author) queries.push({ q: cleanField(title + ' ' + author, 120), isbn: false });
      queries.push({ q: title, isbn: false });
      var idx = 0;
      (function next() {
        if (idx >= queries.length) { resolve(null); return; }
        var cur = queries[idx];
        idx += 1;
        aladinSearch(cur.q).then(function (items) {
          var hit = pickCoverItem(b, items, cur.isbn);
          if (hit && hit.cover) { resolve(hit); return; }
          next();
        });
      })();
    });
  }

  function makeCustomCoverImg(book) {
    var src = cleanCoverUrl(book.cover);
    var img = document.createElement('img');
    img.className = 'custom-cover-img';
    img.alt = '『' + book.title + '』 표지';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.setAttribute('referrerpolicy', 'no-referrer');
    img.setAttribute('data-cover-src', src);
    img.addEventListener('load', function () {
      if (img.getAttribute('data-cover-src') !== src) return;
      if (img.naturalWidth > 0) {
        img.classList.add('show');
        if (img.parentNode && img.parentNode.classList) img.parentNode.classList.add('has-cover');
      } else if (img.parentNode) img.parentNode.removeChild(img);
    });
    img.addEventListener('error', function () {
      // 실제 표지를 불러오지 못하면 타이포 미니 커버를 그대로 보여 줍니다
      if (img.parentNode) img.parentNode.removeChild(img);
      var cur = findCustomByKey(book.key);
      if (cur && cleanCoverUrl(cur.cover) === src) {
        cur.cover = '';
        cur.coverCheckedAt = cur.coverCheckedAt || Date.now();
        writeCustomBooks();
        registerCustomBook(cur);
      }
    });
    img.src = src;
    if (img.complete && img.naturalWidth > 0) img.classList.add('show');
    return img;
  }

  function updateCustomCoverDom(book) {
    if (!book) return;
    for (var i = 0; i < customCardEls.length; i++) {
      if (customCardEls[i].book.key !== book.key) continue;
      var wrap = customCardEls[i].el.querySelector('.cover-wrap');
      if (!wrap) continue;
      var old = wrap.querySelector('img.custom-cover-img');
      if (old && old.parentNode) old.parentNode.removeChild(old);
      if (wrap.classList) wrap.classList.remove('has-cover');
      if (cleanCoverUrl(book.cover)) wrap.appendChild(makeCustomCoverImg(book));
    }
  }

  function fetchCustomCover(b) {
    if (!b || !b.key || !isRemote()) return Promise.resolve(false);
    if (coverLookups[b.key]) return Promise.resolve(false);
    coverLookups[b.key] = 1;
    var attemptAt = Date.now();
    return findCustomCover(b).then(function (hit) {
      delete coverLookups[b.key];
      var cur = findCustomByKey(b.key);
      if (!cur) return false;    // 찾는 사이에 삭제된 책
      cur.coverCheckedAt = attemptAt;
      if (hit && hit.cover) cur.cover = hit.cover;
      writeCustomBooks();
      registerCustomBook(cur);
      updateCustomCoverDom(cur);
      return !!cur.cover;
    }, function () {
      delete coverLookups[b.key];
      return false;
    });
  }

  /* 예전에 저장된(표지 없는) 직접 추가 책도 내 서재를 열 때 한 번만 찾아 채웁니다. */
  function backfillCustomCovers() {
    if (coverBackfillOn || !state.shelfOnly || !isRemote()) return;
    var todo = state.customBooks.filter(function (b) { return !cleanCoverUrl(b.cover) && !b.coverCheckedAt; });
    if (!todo.length) return;
    coverBackfillOn = true;
    (function next(i) {
      if (i >= todo.length) { coverBackfillOn = false; return; }
      var b = todo[i];
      if (!findCustomByKey(b.key)) { next(i + 1); return; }
      fetchCustomCover(b).then(function () { next(i + 1); });
    })(0);
  }
  function findCustom(id) {
    for (var i = 0; i < state.customBooks.length; i++) if (state.customBooks[i].id === id) return state.customBooks[i];
    return null;
  }
  function findCustomByKey(key) {
    for (var i = 0; i < state.customBooks.length; i++) if (state.customBooks[i].key === key) return state.customBooks[i];
    return null;
  }
  function registerCustomBook(b) {
    BOOKS[b.key] = {
      key: b.key, title: b.title, author: b.author, cover: cleanCoverUrl(b.cover),
      text: [b.title, b.author, b.publisher, b.year, b.memo, b.isbn].join(' '), custom: true
    };
  }
  function unregisterCustomBook(b) {
    if (b && BOOKS[b.key] && BOOKS[b.key].custom) delete BOOKS[b.key];
    if (b) delete resolvedIsbnTitles[b.key];
  }
  function writeCustomBooks() {
    if (!state.customBooks.length) {
      try { localStorage.removeItem(KEYS.customBooks); } catch (e) {}
      return;
    }
    writeJSON(KEYS.customBooks, state.customBooks.map(function (b) {
      return { id: b.id, title: b.title, author: b.author, publisher: b.publisher, isbn: b.isbn, year: b.year || '', memo: b.memo, cover: cleanCoverUrl(b.cover), coverCheckedAt: Number(b.coverCheckedAt) || 0, addedAt: b.addedAt, updatedAt: b.updatedAt };
    }));
  }
  function newCustomId() {
    var base = 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
    var id = base, n = 0;
    while (findCustom(id)) { n += 1; id = base + n.toString(36); }
    return id;
  }

  function customShowable() {
    return (state.shelfOnly || state.readOnly) && state.group === 'all' && state.part === 'all' && state.season === 'all' && !state.rec;
  }
  function customBaseOk(b, toks) {
    if (!customShowable()) return false;
    if (toks && toks.length) {
      var blob = (b.title + ' ' + b.author + ' ' + b.publisher + ' ' + b.memo + ' ' + b.isbn).toLowerCase();
      for (var i = 0; i < toks.length; i++) { if (blob.indexOf(toks[i]) === -1) return false; }
    }
    return true;
  }
  function customPasses(b, toks) {
    if (!customBaseOk(b, toks)) return false;
    if (state.readOnly && state.read.indexOf(b.key) < 0) return false;
    if (state.availOnly) {
      var e = getAvail(b.key);
      if (e && !e.err && !(e.a > 0)) return false;
    }
    return true;
  }

  function buildCustomCard(b) {
    var art = el('article', 'card custom hidden');
    art.setAttribute('data-key', b.key);
    art.setAttribute('data-group', 'custom');
    art.setAttribute('data-custom', '1');
    var rb = el('span', 'read-badge', '✅ 읽음');
    rb.setAttribute('aria-hidden', 'true');
    art.appendChild(rb);

    var cw = el('div', 'cover-wrap');
    var cov = el('div', 'custom-cover');
    cov.setAttribute('aria-hidden', 'true');
    cov.appendChild(el('span', 'cc-kicker', '❤️ 내 서재'));
    cov.appendChild(el('span', 'cc-title', b.title));
    if (b.author) cov.appendChild(el('span', 'cc-author', b.author));
    cw.appendChild(cov);
    if (cleanCoverUrl(b.cover)) cw.appendChild(makeCustomCoverImg(b));
    art.appendChild(cw);

    var body = el('div', 'card-body');
    var badges = el('div', 'badges');
    badges.appendChild(el('span', 'subj-badge custom-badge', '➕ 직접 추가'));
    body.appendChild(badges);
    body.appendChild(el('h3', 'title', b.title));

    var pubLine = [b.publisher, b.year, b.isbn ? 'ISBN ' + b.isbn : ''].filter(function (x) { return !!x; }).join(' · ');
    if (b.author || pubLine) {
      var meta = el('p', 'meta');
      if (b.author) meta.appendChild(el('span', 'author', b.author));
      if (b.author && pubLine) meta.appendChild(document.createElement('br'));
      if (pubLine) meta.appendChild(el('span', 'pub', pubLine));
      body.appendChild(meta);
    }
    if (b.memo) {
      var memo = el('p', 'oneline custom-memo');
      memo.appendChild(el('b', '', '메모'));
      memo.appendChild(document.createTextNode(b.memo));
      body.appendChild(memo);
    }

    var acts = el('div', 'card-acts custom-acts');
    var loan = document.createElement('button');
    loan.type = 'button';
    loan.className = 'cact loan';
    loan.setAttribute('data-act', 'loan');
    loan.setAttribute('aria-label', '『' + b.title + '』 도서관 대출 확인');
    loan.appendChild(el('span', 'cact-ico', '📚'));
    loan.appendChild(el('span', 'cact-txt', '도서관 대출 확인'));
    acts.appendChild(loan);

    var row = el('div', 'custom-acts-row');
    var rd = document.createElement('button');
    rd.type = 'button';
    rd.className = 'cact read';
    rd.setAttribute('data-act', 'read');
    rd.setAttribute('aria-pressed', 'false');
    rd.setAttribute('aria-label', '『' + b.title + '』 읽음 표시');
    rd.appendChild(el('span', 'cact-ico', '✅'));
    rd.appendChild(el('span', 'cact-txt', '읽음'));
    row.appendChild(rd);
    var edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'cact edit';
    edit.setAttribute('data-act', 'edit');
    edit.setAttribute('aria-label', '『' + b.title + '』 수정');
    edit.appendChild(el('span', 'cact-ico', '✏️'));
    edit.appendChild(el('span', 'cact-txt', '수정'));
    var del = document.createElement('button');
    del.type = 'button';
    del.className = 'cact del';
    del.setAttribute('data-act', 'del');
    del.setAttribute('aria-label', '『' + b.title + '』 삭제');
    del.appendChild(el('span', 'cact-ico', '🗑️'));
    del.appendChild(el('span', 'cact-txt', '삭제'));
    row.appendChild(edit);
    row.appendChild(del);
    acts.appendChild(row);
    body.appendChild(acts);

    art.appendChild(body);
    return art;
  }

  function renderCustomCards() {
    if (!customGrid) return;
    customGrid.innerHTML = '';
    customCardEls = [];
    state.customBooks.forEach(function (b) {
      var card = buildCustomCard(b);
      customGrid.appendChild(card);
      customCardEls.push({ el: card, book: b });
    });
  }

  function applyCustom(toks) {
    var n = 0;
    customCardEls.forEach(function (item) {
      var ok = customPasses(item.book, toks);
      item.el.classList.toggle('hidden', !ok);
      if (ok) n++;
    });
    var showSection = customShowable() && n > 0;
    if (customSection) customSection.hidden = !showSection;
    if (customCount) customCount.textContent = n + '권';
    return n;
  }

  function paintCustomAvail() {
    customCardEls.forEach(function (item) {
      var btn = item.el.querySelector('.cact.loan');
      if (btn) paintLoanButton(btn, item.book.key, item.book.title);
    });
  }

  function showBookErr(msg) {
    var e = $('bfErr');
    if (!e) return;
    e.textContent = msg || '';
    e.hidden = !msg;
  }

  function openBookSheet(id) {
    var b = id ? findCustom(id) : null;
    state.editingId = b ? b.id : null;
    resetBookSearch();
    if ($('bookSheetTitle')) $('bookSheetTitle').textContent = b ? '책 수정' : '책 직접 추가';
    if ($('bfSave')) $('bfSave').textContent = b ? '수정 저장' : '내 서재에 저장';
    $('bfTitle').value = b ? b.title : '';
    $('bfAuthor').value = b ? b.author : '';
    $('bfPublisher').value = b ? b.publisher : '';
    $('bfIsbn').value = b ? b.isbn : '';
    $('bfMemo').value = b ? b.memo : '';
    showBookErr('');
    openSheet('book');
    setTimeout(function () { try { $('bfTitle').focus(); } catch (e) {} }, 60);
  }

  function saveBookForm(e) {
    if (e && e.preventDefault) e.preventDefault();
    var title = cleanField($('bfTitle').value, 120);
    if (!title) {
      showBookErr('책 제목을 입력해 주세요.');
      try { $('bfTitle').focus(); } catch (err) {}
      return;
    }
    var now = Date.now();
    var fields = {
      title: title,
      author: cleanField($('bfAuthor').value, 80),
      publisher: cleanField($('bfPublisher').value, 80),
      isbn: cleanIsbn($('bfIsbn').value),
      memo: cleanField($('bfMemo').value, 140)
    };
    var editing = state.editingId ? findCustom(state.editingId) : null;
    var picked = activeBookPick();   // 알라딘 검색 후보에서 고른 책(입력칸이 그 책 그대로일 때만)
    if (editing) {
      var prevTitle = editing.title, prevAuthor = editing.author, prevIsbn = editing.isbn;
      var queryChanged = (prevTitle !== fields.title || prevAuthor !== fields.author || prevIsbn !== fields.isbn);
      editing.title = fields.title;
      editing.author = fields.author;
      editing.publisher = fields.publisher;
      editing.isbn = fields.isbn;
      editing.memo = fields.memo;
      editing.updatedAt = now;
      if (picked && picked.cover) {
        editing.cover = picked.cover;          // 고른 판본의 표지를 그대로 저장하고 다시 찾지 않습니다
        editing.coverCheckedAt = now;
        editing.year = picked.year || '';
      } else {
        if (queryChanged) { editing.cover = ''; editing.coverCheckedAt = 0; editing.year = ''; }   // 제목·저자·ISBN이 바뀌면 표지를 다시 찾습니다
        editing.year = editing.year || '';
      }
      if (!editing.addedAt) editing.addedAt = now;
      registerCustomBook(editing);
      delete resolvedIsbnTitles[editing.key];
      Object.keys(state.avail).forEach(function (lk) { if (state.avail[lk]) delete state.avail[lk][editing.key]; });
      if (state.libKey) saveAvail();
      writeCustomBooks();
      state.editingId = null;
      closeSheet('book');
      renderCustomCards();
      paintShelf();
      paintRead();
      paintCustomAvail();
      apply();
      toast('책 정보를 수정했어요');
      if (!(picked && picked.cover) && (queryChanged || (!editing.cover && !editing.coverCheckedAt))) fetchCustomCover(editing);
      return;
    }
    var cb = { id: newCustomId(), key: '', title: fields.title, author: fields.author, publisher: fields.publisher, isbn: fields.isbn, year: picked ? (picked.year || '') : '', memo: fields.memo, addedAt: now, updatedAt: now };
    if (picked && picked.cover) { cb.cover = picked.cover; cb.coverCheckedAt = now; }
    cb.key = 'custom:' + cb.id;
    state.customBooks.push(cb);
    registerCustomBook(cb);
    writeCustomBooks();
    state.editingId = null;
    closeSheet('book');
    if (state.shelfOnly) {
      // 추가한 책이 바로 보이도록 내 서재 안의 다른 필터는 초기화합니다
      if (state.group !== 'all') selectGroup('all');
      state.part = 'all';
      state.season = 'all';
      state.rec = false;
      if (state.q) { searchInput.value = ''; state.q = ''; }
    }
    renderCustomCards();
    paintShelf();
    paintRead();
    paintCustomAvail();
    apply();
    toast('내 서재에 책을 추가했어요 (' + shelfTotal() + '권)');
    if (!(picked && picked.cover)) fetchCustomCover(cb);   // 저장하자마자 실제 책 표지를 찾아 카드에 끼웁니다
  }

  function deleteCustomBook(id) {
    var i = -1;
    for (var j = 0; j < state.customBooks.length; j++) if (state.customBooks[j].id === id) { i = j; break; }
    if (i < 0) return;
    var b = state.customBooks[i];
    state.customBooks.splice(i, 1);
    unregisterCustomBook(b);
    var ri = state.read.indexOf(b.key);
    if (ri >= 0) { state.read.splice(ri, 1); writeRead(); }
    Object.keys(state.avail).forEach(function (lk) { if (state.avail[lk]) delete state.avail[lk][b.key]; });
    if (state.libKey) saveAvail();
    if (state.lib && state.lib.itemKey === b.key) closeSheet('lib');
    if (state.editingId === id) state.editingId = null;
    writeCustomBooks();
    renderCustomCards();
    paintShelf();
    paintRead();
    paintCustomAvail();
    apply();
    toast('내 서재에서 책을 삭제했어요');
  }

  /* ============================================================
     8. 우리동네 도서관 바 · 즐겨찾기
     ============================================================ */
  function renderLibFavs() {
    var box = $('libFavs');
    if (!box) return;
    box.innerHTML = '';
    state.favs.forEach(function (key) {
      var info = libInfo(key);
      if (!info) return;
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'fav-chip' + (state.libKey === key ? ' on' : '');
      b.setAttribute('data-lib', key);
      b.appendChild(document.createTextNode('★ ' + info.name));
      if (String(info.closed || '').trim() && isLibraryClosedToday(info.closed)) {
        b.appendChild(el('span', 'fc-closed', '오늘 휴관'));
      }
      b.title = state.libKey === key ? '다시 누르면 선택 해제' : info.name + ' 우리동네 도서관으로 선택';
      b.setAttribute('aria-pressed', state.libKey === key ? 'true' : 'false');
      b.addEventListener('click', function () {
        if (state.libKey === key) clearLibrary();   // 이미 고른 도서관 칩을 다시 누르면 선택 해제
        else selectLibrary(key);
      });
      box.appendChild(b);
    });
  }

  function updateLibBar() {
    var info = state.libKey ? libInfo(state.libKey) : null;
    var cur = $('libCurrent');
    var nameEl = $('libCurrentName'), subEl = $('libCurrentSub'), closedEl = $('libCurrentClosed');
    if (!info) {
      cur.classList.add('is-empty');
      nameEl.textContent = '도서관을 골라 주세요';
      subEl.textContent = '전국 공공도서관 ' + KR_LIBS.length.toLocaleString('ko-KR') + '곳 · 실시간 대출 조회 ' + KR_LIBS.filter(function (x) { return !!x.engine; }).length + '곳';
      closedEl.hidden = true;
      closedEl.innerHTML = '';
    } else {
      cur.classList.remove('is-empty');
      nameEl.textContent = info.name;
      var live = libLive(info);
      subEl.textContent = libRegionLabel(info) + ' · ' + (info.nw ? (live ? '실시간 대출 조회' : '실시간 조회 준비 중') : (live ? '지역 통합 · 실시간 대출 조회' : '사이트에서 확인'));
      var ct = String(info.closed || '').trim();
      closedEl.innerHTML = '';
      if (ct) {
        closedEl.hidden = false;
        closedEl.appendChild(document.createTextNode(closedNoteText(ct)));
        if (isLibraryClosedToday(ct)) closedEl.appendChild(closedBadgeNode());
      } else {
        closedEl.hidden = true;
      }
    }
    var clearBtn = $('libClearBtn');
    if (clearBtn) clearBtn.hidden = !info;
    var homeLink = $('libHomeLink');
    if (homeLink) {
      var showHome = !!(info && !libLive(info));   // 실시간 조회 미지원·준비 중일 때만 상단에 바로가기
      homeLink.hidden = !showHome;
      if (showHome) fillLibLink(homeLink, info.name, libHomeUrl(info));
    }
    renderLibFavs();
    $('shelfCount').textContent = String(shelfTotal());
    $('libAvailToggle').setAttribute('aria-pressed', state.availOnly ? 'true' : 'false');
    $('shelfToggle').setAttribute('aria-pressed', state.shelfOnly ? 'true' : 'false');
    var at = $('libAvailToggle');
    if (info && !libLive(info)) at.setAttribute('aria-disabled', 'true');
    else at.removeAttribute('aria-disabled');
  }

  function setStatus(text) {
    var s = $('libStatus');
    if (s) s.textContent = text || '';
  }

  function toggleFav(key) {
    if (!libInfo(key)) return;
    var i = state.favs.indexOf(key);
    if (i >= 0) state.favs.splice(i, 1);
    else state.favs.push(key);
    writeFavs();
    renderLibFavs();
    if ($('libPicker') && !$('libPicker').hidden) renderLibPicker();
    toast(i >= 0 ? '즐겨찾기에서 뺐어요' : '즐겨찾기에 담았어요');
  }

  function selectLibrary(key) {
    var info = libInfo(key);
    if (!info) return;
    state.availRunSeq += 1;       // 도서관이 바뀌면 진행 중이던 대출가능 확인은 멈춥니다
    state.availRunning = false;
    state.libKey = key;
    writeJSON(KEYS.lib, key);

    var live = libLive(info);
    if (state.pendingFilter) {
      state.pendingFilter = false;
      if (live) state.availOnly = true;
      else { state.availOnly = false; toast('이 도서관은 실시간 조회를 지원하지 않아 사이트에서 확인해야 해요'); }
    }
    if (!live) state.availOnly = false;

    updateLibBar();
    paintCardAvail();

    if (state.pendingLoanKey) {
      var k = state.pendingLoanKey;
      state.pendingLoanKey = null;
      apply();
      startLibraryLookup(k);
      return;
    }
    apply();
    if (state.availOnly && live) runAvailLookup();
    else if (!state.availOnly) setStatus('');
    toast('「' + info.name + '」을 우리동네 도서관으로 정했어요');
  }

  /* 선택 해제 — 우리동네 도서관을 '고르기 전' 상태로 되돌립니다.
     즐겨찾기(mb.v1.libFavs)와 내 서재(mb.v1.shelf)는 그대로 둡니다.
     keepPicker 가 true 면 도서관 찾기 창은 열어 둔 채 목록만 다시 그립니다
     (목록의 '선택됨'을 다시 누를 때 → 그 자리에서 '선택'으로 바뀜). */
  function clearLibrary(keepPicker) {
    if (!state.libKey) return;
    var prev = libInfo(state.libKey);
    var wasAvailOnly = state.availOnly;
    state.availRunSeq += 1;          // 진행 중이던 대출가능 확인은 멈춥니다
    state.availRunning = false;
    state.libKey = null;
    state.avail = {};                // 이전 도서관 대출 배지·캐시가 섞이지 않게 비웁니다
    try { localStorage.removeItem(KEYS.lib); } catch (e) {}
    try { localStorage.removeItem(KEYS.avail); } catch (e) {}
    state.availOnly = false;         // 도서관 대출 가능만 보기도 함께 끕니다
    var pickerOpen = $('libPicker') && !$('libPicker').hidden;
    if (pickerOpen && !keepPicker) {
      state.pendingLoanKey = null;
      state.pendingFilter = false;
      closeSheet('picker');
    }
    setStatus('');
    updateLibBar();
    paintCardAvail();
    apply();
    if (pickerOpen && keepPicker) renderLibPicker();   // 고른 도서관 행을 바로 '선택'으로
    toast(wasAvailOnly
      ? '도서관 선택을 해제했어요 · ‘도서관 대출 가능만 보기’도 함께 꺼졌어요'
      : (prev ? '「' + prev.name + '」 선택을 해제했어요' : '도서관 선택을 해제했어요'));
  }

  /* ============================================================
     9. 바텀 시트 열기/닫기
     ============================================================ */
  var SHEET_IDS = { picker: 'libPicker', lib: 'libSheet', book: 'bookSheet' };

  function openSheet(name) {
    var s = $(SHEET_IDS[name]);
    if (!s) return;
    s.hidden = false;
    document.body.classList.add('sheet-open');
  }

  function closeSheet(name) {
    var s = $(SHEET_IDS[name]);
    if (s) s.hidden = true;
    var anyOpen = false;
    for (var k in SHEET_IDS) {
      var x = $(SHEET_IDS[k]);
      if (x && !x.hidden) anyOpen = true;
    }
    if (!anyOpen) document.body.classList.remove('sheet-open');
    if (name === 'lib') {
      state.lib = null;
      state.libSeq += 1;
    }
    if (name === 'picker') {
      state.pendingLoanKey = null;
      state.pendingFilter = false;
    }
    if (name === 'book') {
      state.editingId = null;
      showBookErr('');
      resetBookSearch();
    }
  }

  function openPicker() {
    state.pickRegion = '전체';
    state.pickQuery = '';
    $('libQuery').value = '';
    openSheet('picker');
    renderLibPicker();
    askServerLibraries();   // 서버가 알려 주는 실시간 조회 가능 도서관 목록은 필요할 때 한 번만 확인
    setTimeout(function () { try { $('libQuery').focus(); } catch (e) {} }, 60);
  }

  /* ============================================================
     10. 도서관 찾기 (전국 1,355곳 검색 + ★ 즐겨찾기 + 선택)
     ============================================================ */
  function pickMatched(q, region) {
    var out = [];
    var i, info, hay;
    for (i = 0; i < LIBS.length; i++) {
      info = LIBS[i];
      if (AGG_HIDDEN[info.key]) continue;
      if (region !== '전체' && info.region !== region) continue;
      hay = (info.name + ' ' + info.region).toLowerCase();
      if (q && hay.indexOf(q) < 0) continue;
      out.push(info);
    }
    for (i = 0; i < KR_LIBS.length; i++) {
      info = KR_LIBS[i];
      if (region !== '전체' && info.region !== region) continue;
      hay = (info.name + ' ' + info.region + ' ' + info.sigungu).toLowerCase();
      if (q && hay.indexOf(q) < 0) continue;
      out.push(info);
    }
    return out;
  }

  function renderLibPicker() {
    if ($('libPicker').hidden) return;
    var regs = $('libRegions');
    var list = $('libList');
    regs.innerHTML = '';
    libRegions().forEach(function (r) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'lib-region' + (state.pickRegion === r ? ' is-on' : '');
      b.textContent = r;
      b.addEventListener('click', function () {
        state.pickRegion = r;
        renderLibPicker();
      });
      regs.appendChild(b);
    });

    list.innerHTML = '';
    var q = state.pickQuery.trim().toLowerCase();

    var curBar = $('libCurBar'), curBarName = $('libCurBarName');
    if (curBar && curBarName) {
      var curInfo = state.libKey ? libInfo(state.libKey) : null;
      curBar.hidden = !curInfo;
      curBarName.textContent = curInfo ? curInfo.name : '';
    }

    if (!q && state.pickRegion === '전체') {
      list.appendChild(el('p', 'lib-msg pick-empty',
        '도서관 이름이나 동네(예: 정독, 해운대)를 입력하면 전국 공공도서관 ' + KR_LIBS.length.toLocaleString('ko-KR') + '곳 중에서 찾아 고를 수 있어요. 별(★)을 누르면 즐겨찾기에 담겨요.'));
      return;
    }

    var found = pickMatched(q, state.pickRegion);
    if (!found.length) {
      list.appendChild(el('p', 'lib-msg', '찾는 도서관이 없어요. 다른 이름이나 지역으로 찾아보세요.'));
      return;
    }
    if (found.length > PICK_LIMIT) {
      list.appendChild(el('p', 'lib-msg pick-count',
        found.length.toLocaleString('ko-KR') + '곳 중 앞 ' + PICK_LIMIT + '곳만 보여요. 이름이나 구·군을 더 넣어 찾아보세요.'));
    }

    found.slice(0, PICK_LIMIT).forEach(function (info) {
      var live = libLive(info);
      var faved = state.favs.indexOf(info.key) >= 0;
      var chosen = state.libKey === info.key;

      var row = el('div', 'lib-row' + (live ? ' live' : ''));
      var main = el('div', 'lr-main');
      var nm = el('div', 'lr-name', info.name);
      if (info.nw === undefined && !AGG_HIDDEN[info.key]) {
        nm.appendChild(document.createTextNode(' '));
        nm.appendChild(el('span', 'lr-agg', '지역 통합'));
      }
      main.appendChild(nm);
      var sub = el('div', 'lr-region');
      sub.appendChild(document.createTextNode(libRegionLabel(info)));
      if (live) sub.appendChild(el('span', 'lr-badge live', '실시간 조회'));
      else if (!info.site) sub.appendChild(el('span', 'lr-badge', '홈페이지 없음'));
      main.appendChild(sub);
      main.appendChild(closedLineNode(info, 'lr-closed'));

      var star = document.createElement('button');
      star.type = 'button';
      star.className = 'lib-star' + (faved ? ' on' : '');
      star.textContent = '★';
      star.title = '즐겨찾기';
      star.setAttribute('aria-pressed', faved ? 'true' : 'false');
      star.setAttribute('aria-label', info.name + ' 즐겨찾기');
      star.addEventListener('click', function () { toggleFav(info.key); });

      var go = document.createElement('button');
      go.type = 'button';
      go.className = 'lib-go ' + (chosen ? 'on-go' : (live ? 'live-go' : ''));
      go.textContent = chosen ? '선택됨' : '선택';
      go.setAttribute('aria-label', chosen ? info.name + ' 선택 해제' : info.name + ' 우리동네 도서관으로 선택');
      go.addEventListener('click', function () {
        if (chosen) { clearLibrary(true); return; }   // 이미 고른 도서관의 '선택됨'을 다시 누르면 그 자리에서 해제
        closeSheet('picker');
        selectLibrary(info.key);
      });

      row.appendChild(main);
      row.appendChild(star);
      row.appendChild(go);
      list.appendChild(row);
    });
  }

  /* ============================================================
     11. 실시간 대출 조회 — nw_lib_check_start / nw_lib_check_result
     ============================================================ */
  function isCopyAvail(c) {
    if (!c) return false;
    if (c.available) return true;
    var s = String(c.status || '').replace(/\s+/g, ' ').trim();
    return /^대출\s*가능|^비치\s*중/.test(s);
  }

  function normLocText(s) { return String(s || '').replace(/\s+/g, '').toLowerCase(); }

  var LIB_ALIAS = {
    '국채보상운동기념도서관': ['국채보상', '중앙'],
    '국채보상운동기념회관': ['국채보상', '중앙'],
    '대구광역시립중앙도서관': ['중앙'],
    '2.28민주운동기념회관': ['2.28', '228'],
    '2.28학생도서관': ['2.28', '228'],
    '구로구립온누리도서관': ['온누리']
  };

  function libNameVariants(name) {
    var raw = String(name || '');
    var flat = raw.replace(/\s+/g, '').replace(/\([^)]*\)/g, '').replace(/\[[^\]]*\]/g, '');
    var out = [];
    function push(v) {
      var n = normLocText(v);
      if (n && n.length >= 2 && out.indexOf(n) < 0) out.push(n);
    }
    push(raw);
    push(flat);
    var core = flat.replace(/(서울특별시|서울시|부산광역시|대구광역시|인천광역시|광주광역시|대전광역시|울산광역시|세종특별자치시|경기도|강원특별자치도|강원도|충청북도|충청남도|전북특별자치도|전라북도|전라남도|경상북도|경상남도|제주특별자치도|제주도)/g, '')
      .replace(/(통합|시립|구립|군립|도립|교육청|평생학습관|문화정보도서관|문화정보|정보도서관|작은도서관|어린이도서관|어린이|청소년|분관|도서관|문고|기념관|회관)/g, '');
    if (core && core !== flat) push(core);
    (LIB_ALIAS[flat] || LIB_ALIAS[raw.replace(/\s+/g, '')] || []).forEach(push);
    return out;
  }

  function locTagNames(loc) {
    var m = String(loc || '').match(/\[[^\]]{1,14}\]/g) || [];
    return m.map(function (x) { return normLocText(x.replace(/[\[\]]/g, '')); });
  }

  function copyIsMine(loc, name) {
    var a = normLocText(loc);
    if (!a) return false;
    var tags = locTagNames(loc);
    var vars = libNameVariants(name);
    for (var i = 0; i < vars.length; i++) {
      var b = vars[i];
      if (a.indexOf(b) >= 0) return true;
      for (var j = 0; j < tags.length; j++) {
        var t = tags[j];
        if (t && (t.indexOf(b) >= 0 || b.indexOf(t) >= 0)) return true;
      }
    }
    return false;
  }

  function titleScore(copyTitle, want) {
    var a = normKey(copyTitle || ''), b = normKey(want || '');
    if (!a || !b) return 3;
    if (a === b) return 0;
    if (a.indexOf(b) === 0) return 1;
    if (a.indexOf(b) > 0) return 2;
    return 3;
  }

  function copySortKey(c, wantTitle, filterName) {
    if (!c) return 0;
    var score = 0;
    if (filterName && copyIsMine(c.location, filterName)) score += 4;
    if (isCopyAvail(c)) score += 2;
    score += (3 - titleScore(c.title, wantTitle));
    return score;
  }

  function cleanLibLoc(loc) {
    var s = String(loc || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    s = s.replace(/\s*(청구기호|등록번호|대출가능여부|이용대상|매체구분|소장위치|별치기호)\s*[:：].*$/, '');
    s = s.replace(/[·|]\s*$/, '');
    return s.replace(/^[\s·:;,\-]+/, '').replace(/[\s·:;,]+$/, '').trim();
  }

  function shortLibStatus(status) {
    var s = String(status || '').replace(/\s+/g, ' ').trim();
    if (!s) return '대출중';
    if (/대출\s*불가|대출중|관외/.test(s)) return '대출중';
    if (/예약/.test(s)) return '예약중';
    return s.length > 8 ? s.slice(0, 8) : s;
  }

  function copyRow(c) {
    var line = el('div', 'copy');
    var box = el('div', 'call-box');
    box.appendChild(el('span', 'call-label', '청구기호'));
    var scroll = el('span', 'call-scroll');
    var call = String(c.call_no || '').trim();
    scroll.appendChild(el('span', 'call' + (call ? '' : ' empty'), call || '청구기호 없음'));
    box.appendChild(scroll);
    line.appendChild(box);
    var loc = cleanLibLoc(c.location);
    if (loc) line.appendChild(el('div', 'copy-loc', loc));
    if (state.lib && state.lib.filter && copyIsMine(c.location, state.lib.filter)) {
      line.appendChild(el('span', 'copy-mine', '내 도서관'));
    }
    return line;
  }

  function libCoverNode(it) {
    var span = el('span', 'lib-cover');
    var b = BOOKS[it.key];
    if (b && b.cover) {
      var img = document.createElement('img');
      img.loading = 'lazy';
      img.alt = '';
      img.src = b.cover;
      span.appendChild(img);
    }
    return span;
  }

  function libSiteLink(st) {
    var info = libInfo(st.rowKey || st.libKey || st.lib);
    var name = st.name || (info ? info.name : '');
    if (!name) return null;
    var url = libHomeUrl(info) || libHomeUrl({ site: st.site || '' });
    var a = document.createElement('a');
    a.className = 'lib-site-link';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return fillLibLink(a, name, url);   // 주소가 없으면 '도서관 검색 ↗'(네이버 검색)
  }

  /* ---- 도서관 대출 가능 캐시 갱신 + 카드 버튼 표시 ---- */
  function cacheFromResult(r, libKey) {
    if (!r || !r.key) return;
    if (r.error) { putAvail(libKey, r.key, 0, 0, true); return; }
    var copies = Array.isArray(r.copies) ? r.copies : [];
    var a = 0;
    for (var i = 0; i < copies.length; i++) if (isCopyAvail(copies[i])) a++;
    putAvail(libKey, r.key, a, copies.length, false);
  }

  function paintLoanButton(btn, key, title) {
    var info = state.libKey ? libInfo(state.libKey) : null;
    var live = info && libLive(info);
    var e = live ? getAvail(key) : null;
    btn.classList.remove('ok', 'no', 'none');
    var ico, txt, aria;
    if (e && !e.err) {
      if (e.a > 0) { btn.classList.add('ok'); ico = '✅'; txt = '대출가능 ' + e.a; aria = '『' + title + '』 ' + info.name + '에서 대출가능 ' + e.a + '권. 눌러서 상세 보기'; }
      else if (e.n > 0) { btn.classList.add('no'); ico = '📕'; txt = '대출중'; aria = '『' + title + '』 ' + info.name + '에서 지금 대출중. 눌러서 상세 보기'; }
      else { btn.classList.add('none'); ico = '📭'; txt = '소장 없음'; aria = '『' + title + '』 ' + info.name + '에 소장본 없음. 눌러서 상세 보기'; }
    } else {
      ico = '📚'; txt = '도서관 대출 확인'; aria = '『' + title + '』 도서관 대출 확인';
    }
    var iEl = btn.querySelector('.cact-ico'), tEl = btn.querySelector('.cact-txt');
    if (iEl) iEl.textContent = ico;
    if (tEl) tEl.textContent = txt;
    btn.setAttribute('aria-label', aria);
  }

  function paintCardAvail() {
    cardEls.forEach(function (c) {
      var k = c.dataset.key;
      var btn = c.querySelector('.cact.loan');
      if (!btn) return;
      paintLoanButton(btn, k, BOOKS[k] ? BOOKS[k].title : '');
    });
    paintCustomAvail();
  }

  /* ISBN이 있으면 알라딘 검색(nw_search_books_start)으로 정확한 제목을 먼저 확인합니다.
     확인에 실패하거나 ISBN이 없으면 직접 입력한 제목을 그대로 씁니다. */
  function resolveIsbnTitle(b) {
    return new Promise(function (resolve) {
      var isbn = isbnDigits(b && b.isbn);
      if (!b || !validIsbn(isbn) || !isRemote()) { resolve({ title: b ? b.title : '', fromIsbn: false }); return; }
      var done = false;
      var started = Date.now();
      function finish(t, fromIsbn) {
        if (done) return;
        done = true;
        var out = cleanField(t, 120);
        if (fromIsbn && out) resolvedIsbnTitles[b.key] = out;
        resolve({ title: out || b.title, fromIsbn: !!fromIsbn && !!out });
      }
      rpc('nw_search_books_start', { p_q: isbn }).then(function (res) {
        if (res && res.done) {
          var it = (res.items || [])[0];
          finish(it && it.title ? it.title : b.title, !!(it && it.title));
          return;
        }
        var rid = res && res.request_id;
        if (!rid) { finish(b.title, false); return; }
        var tries = 0;
        (function poll() {
          if (done) return;
          if (tries >= 10 || Date.now() - started > 12000) { finish(b.title, false); return; }
          tries += 1;
          setTimeout(function () {
            if (done) return;
            rpc('nw_search_books_result', { p_request_id: rid, p_q: isbn }).then(function (rr) {
              if (rr && rr.done) {
                var it2 = (rr.items || [])[0];
                finish(it2 && it2.title ? it2.title : b.title, !!(it2 && it2.title));
                return;
              }
              poll();
            }).catch(function () { finish(b.title, false); });
          }, 900);
        })();
      }).catch(function () { finish(b.title, false); });
    });
  }

  /* ---- 도서관 대출 조회 시트 ---- */
  function startLibraryLookup(bookKey) {
    var b = BOOKS[bookKey];
    if (!b) return;
    var info = state.libKey ? libInfo(state.libKey) : null;
    if (!info) {
      state.pendingLoanKey = bookKey;
      openPicker();
      toast('먼저 책을 확인할 도서관을 골라 주세요');
      return;
    }
    var engine = engineOf(info);
    var live = liveOk(engine);
    state.libSeq += 1;
    var seq = state.libSeq;
    state.lib = {
      libKey: state.libKey,
      rowKey: state.libKey,
      engine: engine,
      name: info.name,
      site: info.site || '',
      closed: String(info.closed || ''),
      filter: pickFilterName(info),
      built: live,
      items: [{ key: bookKey, title: b.title, queryTitle: b.title }],
      itemKey: bookKey,
      copies: {},
      failed: {},
      pending: [],
      phase: live ? ((b.custom || b.isbn) && b.isbn ? 'isbn' : 'start') : 'unsupported',
      chunkTotal: 1,
      chunkDone: 0,
      seq: seq
    };
    openSheet('lib');
    renderLibSheet();
    if (!live) return;

    if ((b.custom || b.isbn) && b.isbn) {
      // ISBN이 있는 책(직접 추가한 책, 물꼬방 카드): ISBN을 우선해 정확한 제목을 확인한 뒤 도서관에 묻습니다
      resolveIsbnTitle(b).then(function (r) {
        if (!state.lib || state.lib.seq !== seq) return;
        state.lib.items[0].queryTitle = r.title || b.title;
        state.lib.items[0].isbnLookup = !!r.fromIsbn;
        state.lib.phase = 'start';
        renderLibSheet();
        beginLibQueries(seq, info);
      });
      return;
    }
    beginLibQueries(seq, info);
  }

  function beginLibQueries(seq, info) {
    if (!state.lib || state.lib.seq !== seq) return;
    rpc('nw_lib_check_start', {
      p_lib: state.lib.engine,
      p_queries: state.lib.items.map(function (it) { return { key: it.key, title: it.queryTitle || it.title, lib_name: info.name }; })
    }).then(function (res) {
      if (!state.lib || state.lib.seq !== seq) return;
      ((res && res.cached) || []).forEach(function (r) { applyLibResult(r); cacheFromResult(r, state.lib.rowKey); });
      ((res && res.requests) || []).forEach(function (r) {
        if (r && r.id !== undefined && r.id !== null) state.lib.pending.push(r);
      });
      if (!state.lib.pending.length) { finishSingleLookup(); return; }
      state.lib.phase = 'poll';
      renderLibSheet();
      pollLibrary(0);
    }).catch(function (err) {
      if (!state.lib || state.lib.seq !== seq) return;
      if (isMissingFunction(err)) {
        state.lib.phase = 'setup';
      } else if (isUnknownLib(err)) {
        liveDenied[state.lib.engine] = 1;
        state.lib.phase = 'unsupported';
        state.lib.softNote = '이 도서관의 실시간 조회는 서버 준비가 끝나면 열려요.';
      } else {
        state.lib.phase = 'error';
        state.lib.error = (err && err.message) ? String(err.message).slice(0, 120) : '';
      }
      renderLibSheet();
    });
  }

  function applyLibResult(r) {
    if (!state.lib || !r || !r.key) return;
    if (r.error) state.lib.failed[r.key] = r.error;
    state.lib.copies[r.key] = Array.isArray(r.copies) ? r.copies : [];
    if (r.lib) state.lib.lib = r.lib;
  }

  function finishSingleLookup() {
    if (!state.lib) return;
    state.lib.phase = 'done';
    renderLibSheet();
    saveAvail();
    paintCardAvail();
    if (state.availOnly) apply();
  }

  function pollLibrary(tries) {
    if (!state.lib || state.lib.phase !== 'poll') return;
    var limit = Math.max(30, (state.lib.chunkTotal || 1) * 25);
    if (tries > limit) {
      state.lib.phase = 'done';
      state.lib.timedOut = true;
      renderLibSheet();
      return;
    }
    var seq = state.lib.seq;
    setTimeout(function () {
      if (!state.lib || state.lib.seq !== seq) return;
      if (!state.lib.pending.length) { finishSingleLookup(); return; }
      var batch = state.lib.pending.slice(0, LIB_POLL_BATCH);
      var rest = state.lib.pending.slice(LIB_POLL_BATCH);
      rpc('nw_lib_check_result', { p_ids: batch }).then(function (res) {
        if (!state.lib || state.lib.seq !== seq) return;
        ((res && res.results) || []).forEach(function (r) { applyLibResult(r); cacheFromResult(r, state.lib.rowKey); });
        state.lib.pending = ((res && res.pending) || []).concat(rest);
        if (!state.lib.pending.length) { finishSingleLookup(); return; }
        renderLibSheet();
        pollLibrary(tries + 1);
      }).catch(function (err) {
        if (!state.lib || state.lib.seq !== seq) return;
        state.lib.phase = 'error';
        state.lib.error = (err && err.message) ? String(err.message).slice(0, 120) : '';
        renderLibSheet();
      });
    }, 800);
  }

  function renderLibSheet() {
    var body = $('libBody');
    if (!body) return;
    body.innerHTML = '';
    var st = state.lib;
    if (!st) return;

    $('libSheetTitle').textContent = st.name + ' 대출 조회';

    var closedText = String(st.closed || '');
    if (!closedText) {
      var libNow = libInfo(st.rowKey || st.libKey);
      if (libNow) closedText = String(libNow.closed || '');
    }
    if (closedText) {
      var cban = el('div', 'lib-closed-banner');
      cban.appendChild(el('span', 'lcb-cal', '🗓'));
      cban.appendChild(el('span', 'lcb-text', closedNoteText(closedText)));
      if (isLibraryClosedToday(closedText)) cban.appendChild(closedBadgeNode());
      body.appendChild(cban);
    }

    if (st.phase === 'setup' || st.phase === 'error' || st.phase === 'unsupported') {
      if (st.error && window.console) console.warn('[library]', st.error);
      var msg = st.phase === 'setup'
        ? '실시간 도서관 조회를 준비 중이에요. 잠시 뒤 다시 시도하거나, 아래 도서관 사이트에서 직접 확인해 주세요.'
        : (st.phase === 'unsupported'
          ? ((st.softNote ? st.softNote + ' ' : '') + '이 도서관은 앱에서 바로 대출 여부를 조회하지 못해요. 아래 도서관 사이트에서 직접 확인해 주세요.')
          : '도서관에 물어보지 못했어요. 잠시 뒤 다시 시도해 주세요.');
      body.appendChild(el('p', 'cap-status warn', msg));
      if (st.phase !== 'unsupported') {
        var retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'mini-btn solid';
        retry.style.marginTop = '10px';
        retry.textContent = '다시 찾아보기';
        retry.addEventListener('click', function () { startLibraryLookup(st.itemKey); });
        body.appendChild(retry);
      }
      var siteLink = libSiteLink(st);
      if (siteLink) body.appendChild(siteLink);
      return;
    }

    var totalAvail = 0, totalNone = 0, totalWait = 0;
    st.items.forEach(function (it) {
      var copies = st.copies[it.key];
      if (!copies || st.failed[it.key]) { totalWait += 1; return; }
      var av = copies.filter(isCopyAvail);
      if (av.length) totalAvail += 1; else totalNone += 1;
    });

    var sum = el('div', 'lib-summary');
    function stat(num, label, cls) {
      var d = el('div', 'lib-stat' + (cls ? ' ' + cls : ''));
      d.appendChild(el('b', '', num));
      d.appendChild(el('span', '', label));
      sum.appendChild(d);
    }
    stat(st.items.length, '찾아본 책');
    stat(totalAvail, '지금 대출가능', 'ok');
    stat(totalNone, '빌릴 수 없음', 'no');
    body.appendChild(sum);

    if (totalWait) {
      body.appendChild(el('p', 'cap-status', st.phase === 'isbn'
        ? 'ISBN으로 정확한 책 제목을 확인하는 중… 잠시만요'
        : (st.phase === 'done'
          ? '확인하지 못한 책이 ' + totalWait + '권 있어요. 잠시 뒤 다시 찾아봐 주세요.'
          : '도서관에 확인하는 중… ' + totalWait + '권 남았어요')));
    }

    var list = el('div', '');
    st.items.forEach(function (it) {
      var copies = st.copies[it.key];
      var b = BOOKS[it.key];
      if (!copies || st.failed[it.key]) {
        var wcard = el('div', 'lib-book');
        var whead = el('div', 'lib-book-head');
        whead.appendChild(libCoverNode(it));
        var wt = el('div', 'lib-book-title', it.title);
        if (b && b.author) wt.appendChild(el('small', '', b.author));
        whead.appendChild(wt);
        var gaveUp = !!(copies || st.failed[it.key]);
        whead.appendChild(el('span', 'pill wait', gaveUp ? '확인 실패' : '확인 중'));
        wcard.appendChild(whead);
        if (gaveUp) wcard.appendChild(el('div', 'copy-sub', '도서관 응답을 받지 못했어요. 잠시 뒤 다시 찾아봐 주세요.'));
        list.appendChild(wcard);
        return;
      }

      var av = copies.filter(isCopyAvail);
      if (!av.length) return;

      av.sort(function (a, b2) { return copySortKey(b2, it.title, st.filter) - copySortKey(a, it.title, st.filter); });

      var card = el('div', 'lib-book');
      var head = el('div', 'lib-book-head');
      head.appendChild(libCoverNode(it));
      var tt = el('div', 'lib-book-title', it.title);
      if (b && b.author) tt.appendChild(el('small', '', b.author));
      head.appendChild(tt);
      head.appendChild(el('span', 'pill ok', av.length > 1 ? '대출가능 ' + av.length : '대출가능'));
      card.appendChild(head);

      if (st.filter && !av.some(function (c) { return copyIsMine(c.location, st.filter); })) {
        card.appendChild(el('div', 'copy-sub', '고른 도서관 소장 없음 · 인근 도서관 소장본'));
      }

      av.slice(0, 4).forEach(function (c) { card.appendChild(copyRow(c)); });
      if (av.length > 4) card.appendChild(el('div', 'copy-sub', '같은 책이 ' + (av.length - 4) + '권 더 있어요'));
      list.appendChild(card);
    });
    body.appendChild(list);

    var others = [];
    st.items.forEach(function (it) {
      var copies = st.copies[it.key];
      if (!copies || st.failed[it.key]) return;
      if (copies.some(isCopyAvail)) return;
      others.push({ it: it, copies: copies });
    });

    if (others.length) {
      var sep = el('div', 'lib-sep');
      sep.appendChild(el('span', '', '지금은 빌릴 수 없는 책 ' + others.length + '권'));
      body.appendChild(sep);
      others.forEach(function (o) {
        o.copies.sort(function (a, b2) { return copySortKey(b2, o.it.title, st.filter) - copySortKey(a, o.it.title, st.filter); });
      });
      others.forEach(function (o) {
        var b = BOOKS[o.it.key];
        var card = el('div', 'lib-book muted');
        var head = el('div', 'lib-book-head');
        head.appendChild(libCoverNode(o.it));
        var tt = el('div', 'lib-book-title', o.it.title);
        if (b && b.author) tt.appendChild(el('small', '', b.author));
        head.appendChild(tt);
        var stText = o.copies.length ? String(o.copies[0].status || '') : '';
        if (!o.copies.length) head.appendChild(el('span', 'pill no', '이 도서관에 없음'));
        else if (/문의/.test(stText)) head.appendChild(el('span', 'pill wait', '소장정보 확인불가'));
        else head.appendChild(el('span', 'pill no', shortLibStatus(stText)));
        card.appendChild(head);
        if (o.copies.length) {
          o.copies.slice(0, 3).forEach(function (c) { card.appendChild(copyRow(c)); });
          if (o.copies.length > 3) card.appendChild(el('div', 'copy-sub', '같은 책이 ' + (o.copies.length - 3) + '권 더 있어요'));
        }
        body.appendChild(card);
      });
    }

    body.appendChild(el('p', 'lib-note', '청구기호는 서가에서 책을 찾는 번호예요. 대출 여부는 조회한 순간의 상태라서, 방문 전에 한 번 더 확인하시면 좋아요.'));
    var siteLink2 = libSiteLink(st);
    if (siteLink2) body.appendChild(siteLink2);
  }

  /* ============================================================
     12. 도서관 대출 가능만 보기 — 보이는 책들을 묶음으로 확인
     ============================================================ */
  function uncheckedVisibleKeys() {
    var q = state.q.trim().toLowerCase();
    var toks = tokens(q);
    var keys = [];
    cardEls.forEach(function (c) {
      if (!passesBase(c, toks)) return;
      if (getAvail(c.dataset.key)) return;
      keys.push(c.dataset.key);
    });
    if (state.shelfOnly) {
      state.customBooks.forEach(function (b) {
        if (!customBaseOk(b, toks)) return;
        if (getAvail(b.key)) return;
        keys.push(b.key);
      });
    }
    return keys;
  }

  function resolveQueryTitles(keys) {
    var map = {};
    var waits = [];
    keys.forEach(function (k) {
      var b = BOOKS[k];
      if (!b) { map[k] = ''; return; }
      if (b.custom && b.isbn && !resolvedIsbnTitles[k]) {
        waits.push(resolveIsbnTitle(b).then(function (r) { map[k] = r.title || b.title; }));
      } else {
        map[k] = resolvedIsbnTitles[k] || b.title;
      }
    });
    return Promise.all(waits).then(function () { return map; });
  }

  function runAvailLookup() {
    var info = state.libKey ? libInfo(state.libKey) : null;
    if (!state.availOnly || !info || !libLive(info)) return;
    if (state.availRunning) return;
    var keys = uncheckedVisibleKeys();
    if (!keys.length) {
      updateAvailStatus(0, 0, true);
      return;
    }
    state.availRunning = true;
    state.availRunSeq += 1;
    var seq = state.availRunSeq;
    var libKey = state.libKey;
    var engine = engineOf(info);
    var libName = info.name;
    updateAvailStatus(0, keys.length, false);
    resolveQueryTitles(keys).then(function (qtMap) {
      if (seq !== state.availRunSeq) return;
      var chunks = [];
      for (var i = 0; i < keys.length; i += LIB_CHUNK) chunks.push(keys.slice(i, i + LIB_CHUNK));
      var at = 0, checked = 0, total = keys.length;
      var pending = [];

    function alive() {
      return seq === state.availRunSeq && state.availOnly && state.libKey === libKey;
    }
    function stop() {
      if (seq === state.availRunSeq) state.availRunning = false;
    }
    function progress() {
      updateAvailStatus(checked, total, false);
    }
    function sendChunk() {
      if (!alive()) { stop(); return; }
      if (at >= chunks.length) {
        if (!pending.length) { finish(); return; }
        poll(0);
        return;
      }
      var chunk = chunks[at];
      at += 1;
      rpc('nw_lib_check_start', {
        p_lib: engine,
        p_queries: chunk.map(function (k) { return { key: k, title: qtMap[k] || BOOKS[k].title, lib_name: libName }; })
      }).then(function (res) {
        if (!alive()) { stop(); return; }
        ((res && res.cached) || []).forEach(function (r) { cacheFromResult(r, libKey); if (r && r.key) checked += 1; });
        ((res && res.requests) || []).forEach(function (r) {
          if (r && r.id !== undefined && r.id !== null) pending.push(r);
        });
        paintCardAvail();
        apply();
        progress();
        nextChunk();
      }).catch(function (err) {
        if (!alive()) { stop(); return; }
        if (isMissingFunction(err) || isUnknownLib(err)) {
          if (!isMissingFunction(err)) liveDenied[engine] = 1;
          state.availOnly = false;
          state.availRunning = false;
          setStatus('이 도서관은 지금 실시간 조회를 할 수 없어요.');
          apply();
          return;
        }
        chunk.forEach(function (k) { putAvail(libKey, k, 0, 0, true); checked += 1; });
        paintCardAvail();
        apply();
        nextChunk();
      });
    }
    function nextChunk() {
      if (!alive()) { stop(); return; }
      if (at === 0) { sendChunk(); return; }
      setTimeout(sendChunk, LIB_CHUNK_PAUSE);
    }
    function poll(tries) {
      if (!alive()) { stop(); return; }
      if (!pending.length) { finish(); return; }
      if (tries > Math.max(30, chunks.length * 25)) {
        pending.forEach(function (r) { if (r && r.key) { putAvail(libKey, r.key, 0, 0, true); checked += 1; } });
        pending = [];
        finish();
        return;
      }
      setTimeout(function () {
        if (!alive()) { stop(); return; }
        var batch = pending.slice(0, LIB_POLL_BATCH);
        var rest = pending.slice(LIB_POLL_BATCH);
        rpc('nw_lib_check_result', { p_ids: batch }).then(function (res) {
          if (!alive()) { stop(); return; }
          ((res && res.results) || []).forEach(function (r) { cacheFromResult(r, libKey); if (r && r.key) checked += 1; });
          pending = ((res && res.pending) || []).concat(rest);
          paintCardAvail();
          apply();
          progress();
          poll(tries + 1);
        }).catch(function () {
          if (!alive()) { stop(); return; }
          batch.forEach(function (r) { if (r && r.key) { putAvail(libKey, r.key, 0, 0, true); checked += 1; } });
          pending = rest;
          poll(tries + 1);
        });
      }, 800);
    }
    function finish() {
      if (seq !== state.availRunSeq) return;
      state.availRunning = false;
      saveAvail();
      var infoNow = libInfo(state.libKey);
      var m = state.avail[state.libKey] || {};
      var cnt = 0, known = 0;
      Object.keys(m).forEach(function (k2) {
        if (m[k2] && !m[k2].err) { known += 1; if (m[k2].a > 0) cnt += 1; }
      });
      setStatus('🏛 「' + (infoNow ? infoNow.name : '') + '」에서 지금 대출 가능한 책 ' + cnt + '권 (확인 ' + known + '권)');
      paintCardAvail();
      apply();
      // 필터가 바뀌며 새로 보인 책이 있으면 이어서 확인
      setTimeout(function () {
        if (!state.availOnly || state.availRunning) return;
        if (uncheckedVisibleKeys().length) runAvailLookup();
      }, 50);
    }

    progress();
    nextChunk();
    });
  }

  function updateAvailStatus(checked, total, done) {
    var info = state.libKey ? libInfo(state.libKey) : null;
    if (!state.availOnly || !info) { setStatus(''); return; }
    if (done) {
      setStatus('🏛 「' + info.name + '」에서 지금 대출 가능한 책만 보여드려요');
      return;
    }
    setStatus('🏛 「' + info.name + '」에서 대출 가능한 책 확인 중… ' + checked + '/' + total);
  }

  /* ============================================================
     13. 이벤트 연결
     ============================================================ */
  function bind() {
    tabs.forEach(function (t) {
      t.addEventListener('click', function () { selectGroup(t.dataset.group); apply(); });
    });
    srcCards.forEach(function (b) {
      b.addEventListener('click', function () {
        selectGroup(b.dataset.goto);
        apply();
        if (mainEl && mainEl.scrollIntoView) mainEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        else if (window.scrollTo) window.scrollTo({ top: mainEl.offsetTop - 100, behavior: 'smooth' });
      });
    });
    chipBtns.forEach(function (ch) {
      ch.addEventListener('click', function () {
        state.part = ch.dataset.part;
        if (ch.dataset.part === 'all') state.season = 'all';
        apply();
      });
    });
    seasonChips.forEach(function (ch) {
      ch.addEventListener('click', function () { state.season = ch.dataset.season; apply(); });
    });
    recToggle.addEventListener('click', function () { state.rec = !state.rec; apply(); });
    var timer = null;
    searchInput.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { state.q = searchInput.value || ''; apply(); }, 80);
    });
    searchInput.addEventListener('search', function () { state.q = searchInput.value || ''; apply(); });

    /* 카드 버튼 (이벤트 위임) */
    mainEl.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('.cact') : null;
      if (!btn) return;
      var card = btn.closest('.card');
      if (!card) return;
      var key = card.dataset.key;
      var act = btn.getAttribute('data-act');
      if (act === 'loan') startLibraryLookup(key);
      else if (act === 'shelf') toggleShelf(key);
      else if (act === 'read') toggleRead(key);
      else if (act === 'edit') { var cbEdit = findCustomByKey(key); if (cbEdit) openBookSheet(cbEdit.id); }
      else if (act === 'del') { var cbDel = findCustomByKey(key); if (cbDel) deleteCustomBook(cbDel.id); }
    });

    /* 내 서재: 책 직접 추가 · 수정/삭제 시트 */
    if (customAddBtn) customAddBtn.addEventListener('click', function () { openBookSheet(null); });
    var bookForm = $('bookForm');
    if (bookForm) bookForm.addEventListener('submit', saveBookForm);
    var bfCancel = $('bfCancel');
    if (bfCancel) bfCancel.addEventListener('click', function () { closeSheet('book'); });
    if ($('bfSearchBtn')) $('bfSearchBtn').addEventListener('click', function () { runBookSearch(); });
    if ($('bfTitle')) $('bfTitle').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); runBookSearch(); }
    });
    if ($('bfResultsClose')) $('bfResultsClose').addEventListener('click', function () { if ($('bfResults')) $('bfResults').hidden = true; });
    ['bfTitle', 'bfAuthor', 'bfPublisher', 'bfIsbn'].forEach(function (id) {
      var f = $(id);
      if (f) f.addEventListener('input', onBookFieldEdit);
    });

    /* 도서관 바 */
    $('libPickBtn').addEventListener('click', openPicker);
    $('libCurrent').addEventListener('click', openPicker);
    var libClearBtn = $('libClearBtn');
    if (libClearBtn) libClearBtn.addEventListener('click', function () { clearLibrary(); });
    var libPickerClear = $('libPickerClear');
    if (libPickerClear) libPickerClear.addEventListener('click', function () { clearLibrary(); });
    $('shelfToggle').addEventListener('click', function () {
      state.shelfOnly = !state.shelfOnly;
      apply();
      if (state.shelfOnly) backfillCustomCovers();   // 예전에 저장된 표지 없는 책 한 번만 채우기
      if (state.shelfOnly && shelfTotal() === 0) toast('아직 내 서재가 비어 있어요. 책 카드의 ♥ 내 서재 담기나 + 책 직접 추가로 담아 보세요.');
    });
    $('readToggle').addEventListener('click', function () {
      state.readOnly = !state.readOnly;
      apply();
      if (state.readOnly && readTotal() === 0) toast('아직 읽음 표시한 책이 없어요. 책 카드의 ✅ 읽음 버튼을 눌러 표시해 보세요.');
    });
    $('libAvailToggle').addEventListener('click', function () {
      if (!state.availOnly) {
        var info = state.libKey ? libInfo(state.libKey) : null;
        if (!info) {
          state.pendingFilter = true;
          openPicker();
          toast('도서관을 고르면 대출 가능한 책만 보여드려요');
          return;
        }
        if (!libLive(info)) {
          toast('이 도서관은 실시간 대출 조회를 지원하지 않아요');
          return;
        }
        state.availOnly = true;
        apply();
        runAvailLookup();
      } else {
        state.availOnly = false;
        state.availRunSeq += 1;
        state.availRunning = false;
        setStatus('');
        apply();
        paintCardAvail();
      }
      $('libAvailToggle').setAttribute('aria-pressed', state.availOnly ? 'true' : 'false');
    });

    /* 도서관 찾기 시트 */
    $('libQuery').addEventListener('input', function () {
      state.pickQuery = $('libQuery').value || '';
      renderLibPicker();
    });

    var closers = document.querySelectorAll('[data-close]');
    for (var c = 0; c < closers.length; c++) {
      closers[c].addEventListener('click', function (e) {
        closeSheet(e.currentTarget.getAttribute('data-close'));
      });
    }
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeSheet('picker'); closeSheet('lib'); closeSheet('book'); }
    });
  }

  /* ============================================================
     14. 시작
     ============================================================ */
  function boot() {
    $('libTotalCount').textContent = KR_LIBS.length.toLocaleString('ko-KR');
    renderCustomCards();
    bind();
    updateLibBar();
    paintShelf();
    paintRead();
    paintCardAvail();
    apply();
    window.__mbReady = true;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
