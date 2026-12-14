/* 值班排班表
 * 人员池（星期偏好 / 排除）→ 周期内按累计班次公平轮转 → 月历网格 → 手动换班 → 统计 / Excel / 打印
 * 数据统一走 RosterStore（本地 localStorage 或远程 REST），业务代码不直接读写 localStorage。
 */
(function () {
  'use strict';

  var Store = window.RosterStore || null;
  var WD = ['日', '一', '二', '三', '四', '五', '六'];
  var WD_ORDER = [1, 2, 3, 4, 5, 6, 0];      /* 界面上从周一到周日 */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var uid = 0;

  var SAMPLE = [
    { name: '张建国', phone: '13800001101', days: [1, 1, 1, 1, 1, 1, 1], off: false },
    { name: '李海涛', phone: '13800001102', days: [1, 1, 1, 1, 1, 1, 1], off: false },
    { name: '王丽娟', phone: '13800001103', days: [1, 1, 1, 1, 1, 0, 0], off: false },
    { name: '陈志强', phone: '13800001104', days: [1, 1, 1, 1, 1, 1, 1], off: false },
    { name: '赵明远', phone: '13800001105', days: [1, 1, 1, 1, 1, 1, 1], off: false },
    { name: '刘 洋', phone: '13800001106', days: [1, 1, 1, 1, 1, 0, 0], off: false },
    { name: '孙晓红', phone: '13800001107', days: [1, 1, 1, 1, 1, 1, 1], off: false },
    { name: '周文斌', phone: '13800001108', days: [1, 1, 1, 1, 1, 1, 1], off: true }
  ];

  var state = {
    start: '2026-12-14',
    end: '2027-01-10',
    perDay: 2,
    weekendExtra: 1,
    holidays: '2027-01-01,休\n2027-01-02,休\n2027-01-03,休',
    people: []
  };
  var schedule = null;          /* { generatedAt, manual, days:[{date,wd,off,double,people:[id]}] } */
  var sel = null;               /* 当前选中的班次 {date, pid} */

  /* ---------------- 小工具 ---------------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function debounce(fn, ms) {
    var t = null;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function fmt(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function parse(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
  }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); }
  function newPerson(p) {
    p = p || {};
    return {
      id: p.id || ('p' + (++uid) + '_' + Math.random().toString(36).slice(2, 6)),
      name: p.name || '',
      phone: p.phone || '',
      days: Array.isArray(p.days) && p.days.length === 7 ? p.days.map(function (v) { return v ? 1 : 0; }) : [1, 1, 1, 1, 1, 1, 1],
      off: !!p.off
    };
  }
  function personById(id) {
    for (var i = 0; i < state.people.length; i++) if (state.people[i].id === id) return state.people[i];
    return null;
  }

  /* ---------------- 存取：统一走 RosterStore ---------------- */
  function snapshot() {
    return {
      start: state.start, end: state.end, perDay: state.perDay,
      weekendExtra: state.weekendExtra, holidays: state.holidays,
      people: state.people
    };
  }
  var saveState = debounce(function () {
    if (Store) Store.set('state', snapshot()).catch(function () { });
  }, 350);
  /* 关页/切后台时立刻落盘，避免 350ms 防抖窗口内的改动丢掉 */
  function flushState() {
    if (Store) Store.set('state', snapshot()).catch(function () { });
  }
  window.addEventListener('pagehide', flushState);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') flushState();
  });
  function saveSchedule() {
    if (Store && schedule) Store.set('schedule', schedule).catch(function () { });
  }

  /* ---------------- 节假日 ---------------- */
  function holidayMap() {
    var map = {};
    String(state.holidays || '').split(/\r?\n/).forEach(function (line) {
      line = line.trim();
      if (!line || line.charAt(0) === '#') return;
      var parts = line.split(/[,，\s]+/);
      var d = parse(parts[0]);
      if (!d) return;
      var t = (parts[1] || '').replace(/\s/g, '');
      map[fmt(d)] = (t === '休' || t === '不排' || t === 'off') ? 'off'
        : (t === '加倍' || t === 'double' || t === '2') ? 'double' : 'off';
    });
    return map;
  }

  /* ---------------- 排班算法 ---------------- */
  /* 公平轮转：本周期累计班次最少的人优先；同分时上次值班离得最久的人优先；
     再同分时避开前一天已值班的人（减少连班）。 */
  function generate() {
    var s = parse(state.start), e = parse(state.end);
    if (!s || !e) { window.alert('请先选好起止日期。'); return false; }
    if (e < s) { var t = s; s = e; e = t; }
    var span = Math.round((e - s) / 86400000) + 1;
    if (span > 366) { window.alert('周期太长（超过一年），请缩短后再排。'); return false; }

    var pool = state.people.filter(function (p) { return !p.off && p.name.trim(); });
    if (!pool.length) { window.alert('人员池里没有可值班的人。'); return false; }

    var holidays = holidayMap();
    var counts = {};              /* 本周期已排次数 */
    var lastIdx = {};             /* 上次值班是第几天，用来判断「离得最久」 */
    pool.forEach(function (p) { counts[p.id] = 0; lastIdx[p.id] = -999; });

    /* 上一份排班若覆盖同一周期，把它当作历史基线，避免重新生成后有人连排 */
    if (schedule && schedule.days) {
      schedule.days.forEach(function (d, i) {
        (d.people || []).forEach(function (pid) {
          if (counts[pid] === undefined) return;
          counts[pid] += 1;
          lastIdx[pid] = Math.max(lastIdx[pid], i);
        });
      });
    }

    var days = [];
    for (var i = 0; i < span; i++) {
      var d = addDays(s, i);
      var date = fmt(d);
      var wd = d.getDay();
      var hol = holidays[date] || '';
      var off = hol === 'off';
      var dbl = hol === 'double';
      var need = 0;
      if (!off) {
        need = state.perDay + ((wd === 0 || wd === 6) ? state.weekendExtra : 0);
        if (dbl) need = need * 2;
      }
      var picked = [];
      if (!off) {
        var cand = pool.filter(function (p) { return p.days[wd]; });
        /* 先排除前一天已值班的人，凑不够再放开 */
        var fresh = cand.filter(function (p) { return lastIdx[p.id] !== i - 1; });
        var order = function (a, b) {
          if (counts[a.id] !== counts[b.id]) return counts[a.id] - counts[b.id];
          return lastIdx[a.id] - lastIdx[b.id];
        };
        fresh.sort(order);
        cand.sort(order);
        picked = fresh.slice(0, need);
        if (picked.length < need) {
          cand.forEach(function (p) {
            if (picked.length < need && picked.indexOf(p) < 0) picked.push(p);
          });
        }
        picked.forEach(function (p) {
          counts[p.id] += 1;
          lastIdx[p.id] = i;
        });
      }
      days.push({
        date: date, wd: wd, off: off, double: dbl, need: need,
        people: picked.map(function (p) { return p.id; })
      });
    }

    schedule = { generatedAt: new Date().toISOString(), manual: false, days: days };
    sel = null;
    saveSchedule();
    if (Store) {
      var total = days.reduce(function (n, d) { return n + d.people.length; }, 0);
      Store.push('history', {
        at: schedule.generatedAt, start: state.start, end: state.end,
        days: days.length, shifts: total, people: pool.length
      }).catch(function () { });
    }
    return true;
  }

  /* ---------------- 统计 ---------------- */
  function stats() {
    var out = state.people.map(function (p) {
      return { id: p.id, name: p.name || '（未命名）', total: 0, weekend: 0, days: [] };
    });
    var map = {};
    out.forEach(function (s) { map[s.id] = s; });
    if (schedule) {
      schedule.days.forEach(function (d) {
        (d.people || []).forEach(function (pid) {
          var s = map[pid];
          if (!s) return;
          s.total += 1;
          if (d.wd === 0 || d.wd === 6) s.weekend += 1;
          s.days.push(d.date);
        });
      });
    }
    out.sort(function (a, b) { return b.total - a.total || a.name.localeCompare(b.name, 'zh'); });
    return out;
  }

  /* ---------------- 渲染：人员池 ---------------- */
  function renderPeople() {
    var box = $('#rsPeople');
    box.innerHTML = state.people.map(function (p) {
      var dayBtns = WD_ORDER.map(function (w) {
        return '<button type="button" data-act="day" data-wd="' + w + '" aria-pressed="' + (p.days[w] ? 'true' : 'false') + '" title="周' + WD[w] + '">' + WD[w] + '</button>';
      }).join('');
      return '' +
        '<div class="rs-person" data-id="' + p.id + '" data-off="' + (p.off ? '1' : '0') + '">' +
          '<div class="rs-person-h">' +
            '<input class="rs-name" data-f="name" value="' + esc(p.name) + '" placeholder="姓名" maxlength="12" aria-label="姓名">' +
            '<input class="rs-phone" data-f="phone" value="' + esc(p.phone) + '" placeholder="电话（可空）" maxlength="20" aria-label="电话">' +
            '<button type="button" data-act="del" title="从人员池删除" aria-label="删除">×</button>' +
          '</div>' +
          '<div class="rs-days"><span class="lb">可值</span>' + dayBtns + '</div>' +
          '<label class="rs-off"><input type="checkbox" data-act="off"' + (p.off ? ' checked' : '') + '> 本次不参与排班</label>' +
        '</div>';
    }).join('');
    var usable = state.people.filter(function (p) { return !p.off && p.name.trim(); }).length;
    $('#rsPeopleCount').textContent = state.people.length + ' 人 · 可排 ' + usable;
  }

  /* ---------------- 渲染：月历网格 ---------------- */
  function renderGrid() {
    var grid = $('#rsGrid');
    if (!schedule) {
      grid.innerHTML = '<div class="rs-cell" style="grid-column:1/-1; align-items:center; justify-content:center; min-height:120px; color:var(--muted); font-size:13px">— 点「生成排班」开始 —</div>';
      return;
    }
    var byDate = {};
    schedule.days.forEach(function (d) { byDate[d.date] = d; });

    /* 网格从周期开始那周的周一开始，到最后那周的周日结束 */
    var s = parse(schedule.days[0].date), e = parse(schedule.days[schedule.days.length - 1].date);
    var startCell = addDays(s, -((s.getDay() + 6) % 7));      /* 周一为一周之始 */
    var endCell = addDays(e, 6 - ((e.getDay() + 6) % 7));
    var today = fmt(new Date());

    var html = WD_ORDER.map(function (w) {
      return '<div class="rs-wd' + (w === 0 || w === 6 ? ' we' : '') + '">' + WD[w] + '</div>';
    }).join('');

    for (var d = startCell; d <= endCell; d = addDays(d, 1)) {
      var date = fmt(d);
      var row = byDate[date];
      if (!row) {
        html += '<div class="rs-cell out"><div class="rs-day"><b>' + d.getDate() + '</b></div></div>';
        continue;
      }
      var cls = 'rs-cell' + (row.off ? ' off' : '') + (date === today ? ' today' : '');
      var tag = row.off ? '<span class="rs-tag off">不排</span>'
        : row.double ? '<span class="rs-tag dbl">加倍</span>' : '';
      var chips = row.people.map(function (pid) {
        var p = personById(pid);
        var on = sel && sel.date === date && sel.pid === pid;
        return '<button type="button" class="rs-chip' + (on ? ' sel' : '') + '" data-date="' + date + '" data-pid="' + pid + '" title="' +
          esc((p && p.phone) || '') + '">' + esc((p && p.name) || '已删除') + '</button>';
      }).join('');
      if (!row.off && row.people.length < row.need) {
        chips += '<span class="rs-chip empty">缺 ' + (row.need - row.people.length) + ' 人</span>';
      }
      if (row.off) chips = '<span class="rs-chip empty">节假日</span>';
      html += '<div class="' + cls + '">' +
        '<div class="rs-day"><b>' + d.getDate() + '</b><span>' + (d.getMonth() + 1) + '月</span>' + tag + '</div>' +
        '<div class="rs-chips">' + chips + '</div>' +
      '</div>';
    }
    grid.innerHTML = html;
  }

  /* ---------------- 渲染：统计与摘要 ---------------- */
  function renderStats() {
    var rows = stats();
    var max = rows.reduce(function (m, r) { return Math.max(m, r.total); }, 0) || 1;
    var box = $('#rsStats');
    if (!schedule) {
      box.innerHTML = '<p class="empty">还没有排班结果。</p>';
    } else {
      box.innerHTML = rows.map(function (r) {
        var w = Math.round(r.total / max * 100);
        var ww = r.total ? Math.round(r.weekend / r.total * 100) : 0;
        return '<div class="rs-stat">' +
          '<span class="nm" title="' + esc(r.name) + '">' + esc(r.name) + '</span>' +
          '<span class="bar"><i style="width:' + w + '%"><i class="we" style="width:' + ww + '%"></i></i></span>' +
          '<span class="num">' + r.total + ' 班 / 周末 ' + r.weekend + '</span>' +
        '</div>';
      }).join('');
    }

    var foot = $('#rsFoot');
    if (schedule) {
      var total = schedule.days.reduce(function (n, d) { return n + d.people.length; }, 0);
      var gap = schedule.days.filter(function (d) { return !d.off && d.people.length < d.need; }).length;
      var active = rows.filter(function (r) { return r.total > 0; });
      var spread = active.length ? (active[0].total - active[active.length - 1].total) : 0;
      foot.textContent = '共 ' + schedule.days.length + ' 天 · ' + total + ' 个班次 · 最多与最少差 ' + spread + ' 班' + (gap ? ' · ' + gap + ' 天缺人' : '');
      $('#rsSum').innerHTML = '周期 <b>' + schedule.days[0].date + '</b> 至 <b>' + schedule.days[schedule.days.length - 1].date + '</b>，' +
        '每天 <b>' + state.perDay + '</b> 人，周末加 <b>' + state.weekendExtra + '</b> 人；' +
        '参与轮转 <b>' + rows.filter(function (r) { return r.total > 0; }).length + '</b> 人' +
        (schedule.manual ? '；已手动换班' : '');
      $('#rsRange').innerHTML = '共 <b>' + schedule.days.length + '</b> 天 · ' + state.people.filter(function (p) { return !p.off && p.name.trim(); }).length + ' 人';
      $('#rsSub').textContent = schedule.days[0].date + ' — ' + schedule.days[schedule.days.length - 1].date + ' · 每天 ' + state.perDay + ' 人' + (state.weekendExtra ? '（周末 +' + state.weekendExtra + '）' : '');
    } else {
      foot.textContent = '—';
      $('#rsSum').textContent = '填好人员与周期后点「生成排班」。';
      $('#rsRange').innerHTML = '共 <b>0</b> 天';
      $('#rsSub').textContent = '—';
    }
  }

  function renderAll() {
    renderPeople();
    renderGrid();
    renderStats();
  }

  /* ---------------- 导出 Excel（HTML table 伪装 .xls） ---------------- */
  function exportXls() {
    if (!schedule) { window.alert('还没有排班结果。'); return; }
    var rows = stats();
    var head = '<tr><th>日期</th><th>星期</th><th>值班人员</th><th>联系电话</th><th>备注</th></tr>';
    var body = schedule.days.map(function (d) {
      var names = [], phones = [];
      d.people.forEach(function (pid) {
        var p = personById(pid);
        names.push(p ? p.name : '已删除');
        phones.push(p ? p.phone : '');
      });
      var note = d.off ? '节假日不排' : (d.double ? '加倍（' + d.need + ' 人）' : (d.people.length < d.need ? '缺 ' + (d.need - d.people.length) + ' 人' : ''));
      return '<tr><td>' + d.date + '</td><td>周' + WD[d.wd] + '</td><td>' + esc(names.join('、')) + '</td><td>' + esc(phones.join(' / ')) + '</td><td>' + note + '</td></tr>';
    }).join('');
    var statRows = rows.map(function (r) {
      return '<tr><td>' + esc(r.name) + '</td><td>' + r.total + '</td><td>' + r.weekend + '</td></tr>';
    }).join('');

    var html = '<html><head><meta charset="utf-8"><style>' +
      'table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px;font-size:12px}' +
      'th{background:#EFE9DE}' +
      '</style></head><body>' +
      '<h3>值班安排表 ' + schedule.days[0].date + ' 至 ' + schedule.days[schedule.days.length - 1].date + '</h3>' +
      '<table>' + head + body + '</table>' +
      '<h3>班次统计</h3><table><tr><th>姓名</th><th>总班次</th><th>周末班次</th></tr>' + statRows + '</table>' +
      '</body></html>';

    download('值班安排表_' + schedule.days[0].date + '.xls', html, 'application/vnd.ms-excel;charset=utf-8');
  }

  function download(name, content, type) {
    var blob = new Blob(['\ufeff' + content], { type: type || 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  /* ---------------- 交互 ---------------- */
  function bind() {
    $('#rsStart').addEventListener('change', function () {
      state.start = this.value;
      /* 结束日期没填或早于开始，自动给 4 周 */
      var s = parse(state.start);
      if (s && (!parse(state.end) || parse(state.end) < s)) {
        state.end = fmt(addDays(s, 27));
        $('#rsEnd').value = state.end;
      }
      saveState();
    });
    $('#rsEnd').addEventListener('change', function () { state.end = this.value; saveState(); });
    $('#rsPerDay').addEventListener('change', function () { state.perDay = +this.value; saveState(); });
    $('#rsWeekendExtra').addEventListener('change', function () { state.weekendExtra = +this.value; saveState(); });
    $('#rsHolidays').addEventListener('input', function () { state.holidays = this.value; saveState(); });

    /* 人员池：改名 / 改电话 / 切星期 / 排除 / 删除 */
    var people = $('#rsPeople');
    people.addEventListener('input', function (e) {
      var card = e.target.closest('.rs-person');
      if (!card) return;
      var p = personById(card.getAttribute('data-id'));
      if (!p) return;
      var f = e.target.getAttribute('data-f');
      if (f === 'name') p.name = e.target.value;
      else if (f === 'phone') p.phone = e.target.value;
      else return;
      saveState();
      $('#rsPeopleCount').textContent = state.people.length + ' 人 · 可排 ' +
        state.people.filter(function (x) { return !x.off && x.name.trim(); }).length;
    });
    people.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-act]');
      if (!btn) return;
      var card = btn.closest('.rs-person');
      var p = personById(card.getAttribute('data-id'));
      if (!p) return;
      var act = btn.getAttribute('data-act');
      if (act === 'day') {
        var w = +btn.getAttribute('data-wd');
        p.days[w] = p.days[w] ? 0 : 1;
        btn.setAttribute('aria-pressed', p.days[w] ? 'true' : 'false');
      } else if (act === 'del') {
        state.people = state.people.filter(function (x) { return x.id !== p.id; });
        renderPeople();
      }
      saveState();
    });
    people.addEventListener('change', function (e) {
      if (e.target.getAttribute('data-act') !== 'off') return;
      var card = e.target.closest('.rs-person');
      var p = personById(card.getAttribute('data-id'));
      if (!p) return;
      p.off = e.target.checked;
      card.setAttribute('data-off', p.off ? '1' : '0');
      saveState();
      $('#rsPeopleCount').textContent = state.people.length + ' 人 · 可排 ' +
        state.people.filter(function (x) { return !x.off && x.name.trim(); }).length;
    });

    $('#rsAddPerson').addEventListener('click', function () {
      state.people.push(newPerson({ name: '' }));
      saveState();
      renderPeople();
      var last = $('#rsPeople').lastElementChild;
      if (last) last.querySelector('.rs-name').focus();
    });

    $('#rsSample').addEventListener('click', function () {
      if (!window.confirm('用示例人员替换当前人员池？（排班结果会保留）')) return;
      state.people = SAMPLE.map(newPerson);
      saveState();
      renderPeople();
    });

    $('#rsRun').addEventListener('click', function () {
      if (!generate()) return;
      renderAll();
    });

    $('#rsXls').addEventListener('click', exportXls);
    $('#rsPrint').addEventListener('click', function () {
      if (!schedule) { window.alert('先排班再打印。'); return; }
      window.print();
    });

    $('#rsClearAll').addEventListener('click', function () {
      if (!window.confirm('清空本机的排班数据（人员、周期、排班结果）？')) return;
      if (Store) Store.clear().catch(function () { });
      state.people = SAMPLE.map(newPerson);
      state.start = '2026-12-14';
      state.end = '2027-01-10';
      state.perDay = 2;
      state.weekendExtra = 1;
      state.holidays = '2027-01-01,休\n2027-01-02,休\n2027-01-03,休';
      schedule = null;
      sel = null;
      syncForm();
      renderAll();
    });

    /* 手动换班：点第一个人 → 点第二个人，两人的班对调 */
    $('#rsGrid').addEventListener('click', function (e) {
      var chip = e.target.closest('.rs-chip[data-pid]');
      if (!chip || !schedule) return;
      var date = chip.getAttribute('data-date');
      var pid = chip.getAttribute('data-pid');
      if (!sel) {
        sel = { date: date, pid: pid };
        chip.classList.add('sel');
        $('#rsSwapHint').textContent = '已选 ' + (personById(pid) || {}).name + '，再点一个人完成互换';
        return;
      }
      if (sel.date === date && sel.pid === pid) {         /* 再点一次取消 */
        sel = null;
        renderGrid();
        $('#rsSwapHint').textContent = '点两个人可以互换班次';
        return;
      }
      var a = schedule.days.filter(function (d) { return d.date === sel.date; })[0];
      var b = schedule.days.filter(function (d) { return d.date === date; })[0];
      if (!a || !b) { sel = null; renderGrid(); return; }
      var ia = a.people.indexOf(sel.pid), ib = b.people.indexOf(pid);
      if (ia < 0 || ib < 0) { sel = null; renderGrid(); return; }
      a.people[ia] = pid;
      b.people[ib] = sel.pid;
      schedule.manual = true;
      sel = null;
      saveSchedule();
      renderGrid();
      renderStats();
      $('#rsSwapHint').textContent = '已换班，统计已更新';
      setTimeout(function () { $('#rsSwapHint').textContent = '点两个人可以互换班次'; }, 2500);
    });
  }

  function syncForm() {
    $('#rsStart').value = state.start;
    $('#rsEnd').value = state.end;
    $('#rsPerDay').value = String(state.perDay);
    $('#rsWeekendExtra').value = String(state.weekendExtra);
    $('#rsHolidays').value = state.holidays;
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    var pState = Store ? Store.get('state', null) : Promise.resolve(null);
    var pSched = Store ? Store.get('schedule', null) : Promise.resolve(null);
    Promise.all([pState, pSched]).then(function (res) {
      var d = res[0], s = res[1];
      if (d && Array.isArray(d.people) && d.people.length) {
        state.start = d.start || state.start;
        state.end = d.end || state.end;
        state.perDay = +d.perDay || 2;
        state.weekendExtra = d.weekendExtra == null ? 1 : +d.weekendExtra;
        state.holidays = typeof d.holidays === 'string' ? d.holidays : state.holidays;
        state.people = d.people.map(newPerson);
      } else {
        state.people = SAMPLE.map(newPerson);
      }
      if (s && Array.isArray(s.days) && s.days.length) schedule = s;

      syncForm();
      bind();
      renderAll();
    }).catch(function (err) {
      if (window.console) console.error('[roster] 初始化失败', err);
      if (!state.people.length) state.people = SAMPLE.map(newPerson);
      syncForm();
      bind();
      renderAll();
    });

    /* 离线：注册 Service Worker */
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () { });
      });
    }
  }
  boot();
})();
