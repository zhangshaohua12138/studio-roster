/* 小系统 · 值班排班表 */
(function(){
  "use strict";

  var SAMPLE = "张建国,13800001101\n李海涛,13800001102\n王丽娟,13800001103\n陈志强,13800001104\n赵明远,13800001105\n刘 洋,13800001106\n孙晓红,13800001107\n周文斌,13800001108";
  var WD = ["周日","周一","周二","周三","周四","周五","周六"];
  var $ = function(id){ return document.getElementById(id); };
  var rows = [];

  function esc(s){
    return String(s).replace(/[&<>"']/g, function(c){
      return ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c];
    });
  }

  function parsePeople(){
    return $("rsList").value.split(/\r?\n/).map(function(line){
      var t = line.trim();
      if (!t) return null;
      var parts = t.split(/[,，\t]+/);
      var name = (parts.shift() || "").replace(/\s+/g, "");
      if (!name) return null;
      return { name: name, phone: (parts.join("").replace(/\s+/g, "") || "") };
    }).filter(Boolean);
  }

  function parseDate(str){
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str || "");
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return isNaN(d.getTime()) ? null : d;
  }

  function fmt(d){
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function shuffle(arr){
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--){
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function build(){
    var people = parsePeople();
    var start = parseDate($("rsStart").value);
    var weeks = parseInt($("rsWeeks").value, 10) || 4;
    var perDay = parseInt($("rsPerDay").value, 10) || 1;
    var weekendExtra = $("rsWeekend").checked;
    var counts = {};
    people.forEach(function(p){ counts[p.name] = 0; });

    rows = [];
    if (!people.length || !start){
      render(people, counts, 0);
      return;
    }

    var prevNames = [];
    var totalDays = weeks * 7;
    for (var i = 0; i < totalDays; i++){
      var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      var wd = d.getDay();
      var weekend = (wd === 0 || wd === 6);
      var need = Math.min(people.length, perDay + (weekend && weekendExtra ? 1 : 0));

      var pool = shuffle(people);
      pool.sort(function(a, b){ return counts[a.name] - counts[b.name]; });

      /* 尽量不连排：优先挑昨天没值的 */
      var fresh = pool.filter(function(p){ return prevNames.indexOf(p.name) === -1; });
      var pool2 = fresh.length >= need ? fresh : pool;
      var picked = pool2.slice(0, need);
      picked.forEach(function(p){ counts[p.name]++; });
      prevNames = picked.map(function(p){ return p.name; });

      rows.push({
        date: fmt(d),
        wd: WD[wd],
        weekend: weekend,
        people: picked
      });
    }
    render(people, counts, perDay);
  }

  function render(people, counts, perDay){
    var body = $("rsBody");
    var start = parseDate($("rsStart").value);

    if (!rows.length){
      body.innerHTML = '<tr><td colspan="3" style="padding:20px;text-align:center;color:#8a97a3">先填起始日期和人员名单</td></tr>';
      $("rsRange").innerHTML = "共 <b>0</b> 天";
      $("rsSum").innerHTML = "";
      $("rsFoot").textContent = "—";
      $("rsSub").textContent = "—";
      return;
    }

    body.innerHTML = rows.map(function(r){
      var ppl = r.people.map(function(p){
        return '<span class="pp"><b>' + esc(p.name) + '</b>' +
               (p.phone ? '<i>' + esc(p.phone) + '</i>' : '') + '</span>';
      }).join("");
      return '<tr' + (r.weekend ? ' class="is-holiday"' : '') + '>' +
             '<td class="num" style="white-space:nowrap">' + r.date + '</td>' +
             '<td class="who-cell">' + r.wd + (r.weekend ? ' <span style="color:#a08a4a">· 周末</span>' : '') + '</td>' +
             '<td class="ppl">' + ppl + '</td>' +
             '</tr>';
    }).join("");

    var last = rows[rows.length - 1];
    $("rsRange").innerHTML = "共 <b>" + rows.length + "</b> 天 · " + people.length + " 人";
    $("rsSub").textContent = "排班周期：" + rows[0].date + " 至 " + last.date + " · 每日 " + perDay + " 人（周末加人）";

    /* 统计 */
    var vals = people.map(function(p){ return { name: p.name, n: counts[p.name] || 0 }; })
      .sort(function(a, b){ return b.n - a.n; });
    var max = vals.length ? vals[0].n : 0;
    var min = vals.length ? vals[vals.length - 1].n : 0;
    $("rsSum").innerHTML = vals.map(function(v){
      return "<div>" + esc(v.name) + " <b>" + v.n + "</b> 次</div>";
    }).join("");
    var totalShifts = vals.reduce(function(s, v){ return s + v.n; }, 0);
    $("rsFoot").textContent = "共 " + totalShifts + " 人次 · 最多 " + max + " 次 / 最少 " + min + " 次" + (max - min <= 1 ? " · 已均摊" : "");
  }

  function exportCsv(){
    if (!rows.length) return;
    var lines = [
      ["值班安排表"],
      ["周期", rows[0].date + " 至 " + rows[rows.length - 1].date],
      [],
      ["日期", "星期", "值班人员", "联系电话"]
    ];
    rows.forEach(function(r){
      lines.push([r.date, r.wd + (r.weekend ? "（周末）" : ""),
        r.people.map(function(p){ return p.name; }).join("、"),
        r.people.map(function(p){ return p.phone || ""; }).join("、")]);
    });
    var csv = lines.map(function(row){
      return row.map(function(c){
        var s = String(c == null ? "" : c);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(",");
    }).join("\r\n");
    var blob = new Blob(["\ufeff" + csv], {type: "text/csv;charset=utf-8"});
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "值班安排表_" + rows[0].date + ".csv";
    document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1200);
  }

  ["rsStart","rsWeeks","rsPerDay","rsWeekend"].forEach(function(id){
    $(id).addEventListener("change", build);
  });
  $("rsList").addEventListener("input", build);
  $("rsRun").addEventListener("click", build);
  $("rsCsv").addEventListener("click", exportCsv);
  $("rsPrint").addEventListener("click", function(){
    var st = $("pageStyle");
    if (!st){ st = document.createElement("style"); st.id = "pageStyle"; document.head.appendChild(st); }
    st.textContent = "@page{size:A4 portrait;margin:12mm}";
    window.print();
  });

  build();
})();
