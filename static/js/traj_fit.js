/*

Fits of the Trajectories window (z(t), |v|(t) and x–y).

One fit per tracked curve, drawn dashed in the curve's color (solid in « fit only » mode,
where the curves themselves are hidden). Hovering a fit line gives its formula and R².

Models:
  - mean         y = c                     (polynomial of degree 0: the former ⟨z⟩ line)
  - linear       y = c0 + c1·x
  - polynomial   y = c0 + c1·x + … + cn·xⁿ (degree 2 to 6)
  - exponential  y = a·exp(b·(x − x0)) + c (x0 = first point of the fitted range)

x is the simulation time (a.u.) on z(t) and |v|(t), and x itself on the x–y graph (y as a
function of x).

Which points:
  - all     one fit per tracked curve, over the DISPLAYED window (zoom on a stretch to fit
            it alone; the whole curve on x–y);
  - picked  ONE fit through the points clicked on the curves (« pick » mode: a click takes
            the nearest sample of the nearest curve, a click on a picked point removes it).
            Its formula is written under the graph. The picks are cleared with the
            trajectories (reset), since the samples they point to are gone.
Everything runs in the browser, least squares; the curves are decimated to at most
FIT_MAX_PTS points, and a fit is recomputed at most every FIT_REFRESH_MS per curve, since
draw_trajectories runs on every frame.

*/

var FIT_MAX_PTS = 2000
var FIT_REFRESH_MS = 400
var FIT_MAX_DEG = 6
var traj_fits = { xy:[], z:[], v:[] }        // fits of the last drawing, per graph -> hover tooltip
var _fit_cache = {}                          // key: object name + graph -> { at, sig, fit }
var traj_picks = { xy:[], z:[], v:[] }       // picked points: { obj, k (sample index), x, y, color }
var traj_pick_on = { xy:false, z:false, v:false }   // « pick » mode armed on that graph
var traj_pick_fit = { xy:null, z:null, v:null }     // the fit through the picks, if any

function traj_fit_cfg(view){                 // settings of one graph, whatever an older scene saved
      if (typeof traj_fit !== 'object' || !traj_fit){ traj_fit = {} }
      var c = traj_fit[view]
      if (!c || typeof c !== 'object'){ c = traj_fit[view] = {} }
      if (['none', 'mean', 'linear', 'poly', 'exp'].indexOf(c.type) < 0){ c.type = (view === 'z') ? 'mean' : 'none' }
      c.deg = Math.max(2, Math.min(FIT_MAX_DEG, Math.round(c.deg) || 2))
      c.only = !!c.only
      if (c.scope !== 'picked'){ c.scope = 'all' }
      return c
}

//------------------------------------------------------------------ least squares

function _solve(A, b){                       // Gauss with partial pivoting; null if singular
      var n = b.length
      for (var i=0;i<n;i++){
            var p = i
            for (var r=i+1;r<n;r++){ if (Math.abs(A[r][i]) > Math.abs(A[p][i])){ p = r } }
            if (Math.abs(A[p][i]) < 1e-12){ return null }
            var t = A[i]; A[i] = A[p]; A[p] = t; var tb = b[i]; b[i] = b[p]; b[p] = tb
            for (var r=i+1;r<n;r++){
                  var f = A[r][i]/A[i][i]
                  for (var c=i;c<n;c++){ A[r][c] -= f*A[i][c] }
                  b[r] -= f*b[i]
            }
      }
      var x = new Array(n)
      for (var i=n-1;i>=0;i--){
            var s = b[i]
            for (var c=i+1;c<n;c++){ s -= A[i][c]*x[c] }
            x[i] = s/A[i][i]
      }
      return x
}

function _r2(xs, ys, f){
      var m = 0; for (var i=0;i<ys.length;i++){ m += ys[i] } m /= ys.length
      var ss = 0, st = 0
      for (var i=0;i<ys.length;i++){ var e = ys[i] - fit_eval(f, xs[i]); ss += e*e; st += (ys[i]-m)*(ys[i]-m) }
      return st > 0 ? 1 - ss/st : 1
}

function fit_poly(xs, ys, deg){

      /*
      Polynomial least squares. Solved on u = (x − m)/s, centred and scaled, otherwise the
      normal equations are hopeless as soon as x reaches a few thousand (t⁶ ~ 10²⁰); the
      coefficients are then expanded back in powers of x, which is what one wants to read.
      */

      var n = xs.length; if (deg > n-1){ return null }
      var m = 0; for (var i=0;i<n;i++){ m += xs[i] } m /= n
      var s = 0; for (var i=0;i<n;i++){ s = Math.max(s, Math.abs(xs[i]-m)) } s = s || 1
      var N = deg + 1, A = [], b = []
      for (var r=0;r<N;r++){ A.push(new Array(N).fill(0)); b.push(0) }
      var pw = new Array(2*deg+1)
      for (var i=0;i<n;i++){
            var u = (xs[i]-m)/s; pw[0] = 1
            for (var k=1;k<=2*deg;k++){ pw[k] = pw[k-1]*u }
            for (var r=0;r<N;r++){ b[r] += pw[r]*ys[i]; for (var c=0;c<N;c++){ A[r][c] += pw[r+c] } }
      }
      var q = _solve(A, b); if (!q){ return null }
      // p(x) = Σ q_k ((x − m)/s)^k  ->  Σ c_j x^j   (binomial expansion)
      var c = new Array(N).fill(0)
      for (var k=0;k<N;k++){
            var qk = q[k]/Math.pow(s, k), binom = 1
            for (var j=0;j<=k;j++){                  // C(k,j) x^j (−m)^(k−j)
                  c[j] += qk*binom*Math.pow(-m, k-j)
                  binom = binom*(k-j)/(j+1)
            }
      }
      var f = { kind:'poly', c:c }
      f.r2 = _r2(xs, ys, f)
      return f
}

function fit_exp(xs, ys){

      /*
      y = a·exp(b·(x − x0)) + c. For a given b the model is linear in (a, c): two-parameter
      least squares. The residual is then minimised over b alone, first on a coarse grid of
      rates (in units of the fitted span, decays as well as growths), then by golden section
      around the best one.
      */

      var n = xs.length; if (n < 3){ return null }
      var x0 = Infinity, x1 = -Infinity
      for (var i=0;i<n;i++){ if (xs[i] < x0){ x0 = xs[i] } if (xs[i] > x1){ x1 = xs[i] } }
      var span = (x1 - x0) || 1
      function ac(b){                          // best (a, c) for this b, and the residual
            var s11=0, s1=0, sy1=0, sy=0
            for (var i=0;i<n;i++){ var e = Math.exp(b*(xs[i]-x0)); s11 += e*e; s1 += e; sy1 += ys[i]*e; sy += ys[i] }
            var det = s11*n - s1*s1; if (!(Math.abs(det) > 1e-12)){ return null }
            var a = (sy1*n - s1*sy)/det, c = (s11*sy - s1*sy1)/det, ss = 0
            for (var i=0;i<n;i++){ var r = ys[i] - (a*Math.exp(b*(xs[i]-x0)) + c); ss += r*r }
            return { a:a, c:c, ss:ss }
      }
      var best = null, bb = 0, K = 30, RATIO = Math.pow(300, 1/K)
      for (var g=-K; g<=K; g++){                // |rate| from 0.1/span to 30/span, both signs
            if (g === 0){ continue }
            var b = (g < 0 ? -1 : 1)*0.1*Math.pow(300, (Math.abs(g)-1)/(K-1))/span
            var r = ac(b); if (r && (!best || r.ss < best.ss)){ best = r; bb = b }
      }
      if (!best){ return null }
      // golden section between the neighbouring grid rates
      var lo = bb/RATIO, hi = bb*RATIO, gr = (Math.sqrt(5)-1)/2
      if (lo > hi){ var t = lo; lo = hi; hi = t }
      var c1 = hi - gr*(hi-lo), c2 = lo + gr*(hi-lo), f1 = ac(c1), f2 = ac(c2)
      for (var it=0; it<40 && f1 && f2; it++){
            if (f1.ss < f2.ss){ hi = c2; c2 = c1; f2 = f1; c1 = hi - gr*(hi-lo); f1 = ac(c1) }
            else { lo = c1; c1 = c2; f1 = f2; c2 = lo + gr*(hi-lo); f2 = ac(c2) }
      }
      var bm = (lo + hi)/2, rm = ac(bm)
      if (rm && rm.ss < best.ss){ best = rm; bb = bm }
      var f = { kind:'exp', a:best.a, b:bb, c:best.c, x0:x0 }
      f.r2 = _r2(xs, ys, f)
      return f
}

function fit_eval(f, x){
      if (f.kind === 'exp'){ return f.a*Math.exp(f.b*(x - f.x0)) + f.c }
      var y = 0; for (var j=f.c.length-1;j>=0;j--){ y = y*x + f.c[j] }
      return y
}

function fit_min_pts(type, deg){ return { mean:1, linear:2, poly:deg+1, exp:3 }[type] || 2 }

function fit_run(type, deg, xs, ys){
      if (xs.length < fit_min_pts(type, deg) || xs.length < 1){ return null }
      if (type === 'mean'){ return fit_poly(xs, ys, 0) }
      if (type === 'linear'){ return fit_poly(xs, ys, 1) }
      if (type === 'poly'){ return fit_poly(xs, ys, deg) }
      if (type === 'exp'){ return fit_exp(xs, ys) }
      return null
}

function _num(v){                               // compact number for the formulas
      if (!isFinite(v)){ return String(v) }
      var a = Math.abs(v)
      if (a !== 0 && (a >= 1e4 || a < 1e-3)){ return v.toExponential(3) }
      return String(+v.toPrecision(4))
}

function fit_formula(f, xn, yn){
      if (!f){ return '' }
      if (f.kind === 'exp'){
            var s = yn + ' = ' + _num(f.a) + '·exp(' + _num(f.b) + '·(' + xn + (f.x0 >= 0 ? ' − ' : ' + ') + _num(Math.abs(f.x0)) + ')) '
                  + (f.c < 0 ? '− ' : '+ ') + _num(Math.abs(f.c))
            if (f.b !== 0){ s += '  (' + (f.b < 0 ? 'τ' : 'growth time') + ' = ' + _num(1/Math.abs(f.b)) + ')' }
            return s
      }
      var s = ''
      for (var j=0;j<f.c.length;j++){
            var c = f.c[j]
            var term = _num(Math.abs(c)) + (j === 0 ? '' : '·' + xn + (j > 1 ? '<sup>' + j + '</sup>' : ''))
            s += (j === 0 ? (c < 0 ? '−' : '') : (c < 0 ? ' − ' : ' + ')) + term
      }
      return yn + ' = ' + s
}

//------------------------------------------------------------------ per curve, cached

function traj_fit_curve(obj, view, k0, k1){

      /*
      Fit of one tracked object on one graph, over the samples k0..k1 (the displayed window).
      Cached: recomputed only when the window or the settings change, or FIT_REFRESH_MS after
      the previous fit while the curve keeps growing.
      */

      var cfg = traj_fit_cfg(view); if (cfg.type === 'none' || obj._ghost){ return null }   // kept runs: curve only
      var tr = obj.traj; if (!tr){ return null }
      var fy = (view === 'xy') ? tr.y : tr[view], fx = (view === 'xy') ? tr.x : null
      if (!fy || fy.length < 2){ return null }
      var n = fy.length
      k0 = Math.max(0, Math.floor(k0)); k1 = Math.min(n-1, Math.ceil(k1))
      if (k1 - k0 < 1){ return null }
      var key = (obj.name || obj.uuid) + '|' + view
      var sig = cfg.type + '|' + cfg.deg + '|' + k0 + '|' + (k1 === n-1 ? 'end' : k1)
      var now = performance.now(), c = _fit_cache[key]
      if (c && c.sig === sig && (c.n === n || now - c.at < FIT_REFRESH_MS)){ return c.fit }
      var st = Math.max(1, Math.ceil((k1 - k0 + 1)/FIT_MAX_PTS)), xs = [], ys = []
      for (var k=k0;k<=k1;k+=st){
            var x = fx ? fx[k] : traj_time_at(k, n), y = fy[k]
            if (isFinite(x) && isFinite(y)){ xs.push(x); ys.push(y) }
      }
      var f = fit_run(cfg.type, cfg.deg, xs, ys)
      _fit_cache[key] = { at:now, sig:sig, n:n, fit:f }
      return f
}

function traj_fit_reset_cache(){ _fit_cache = {} }

//------------------------------------------------------------------ picked points

function traj_pick_clear(view){                     // view omitted: every graph (trajectories reset)
      var vs = view ? [view] : ['xy', 'z', 'v']
      for (var i=0;i<vs.length;i++){ traj_picks[vs[i]] = []; traj_pick_fit[vs[i]] = null }
      traj_fit_refresh_info()
}

function traj_pick_at(view, p){

      /*
      Click at p (canvas px) on graph `view` in pick mode: removes a picked point under the
      cursor, otherwise adds the nearest sample of the nearest tracked curve (within a few
      pixels). Returns true if something changed.
      */

      var v = traj_view[view]; if (!v){ return false }
      var PX = function(a){ return v.L + (a - v.a0)/((v.a1 - v.a0) || 1)*v.W }
      var PY = function(b){ return traj_px_y(v, b) }
      var list = traj_picks[view]
      for (var i=0;i<list.length;i++){                       // a click on a picked point removes it
            var q = list[i], qx = (view === 'xy') ? PX(q.x) : PX(q.k)
            if (Math.hypot(qx - p.x, PY(q.y) - p.y) < 6){ list.splice(i, 1); traj_pick_refit(view); return true }
      }
      var t = tracked_objects(), best = null, bd = 9
      for (var i=0;i<t.length;i++){
            var tr = t[i].traj; if (!tr){ continue }
            var fy = (view === 'xy') ? tr.y : tr[view]; if (!fy || fy.length < 1){ continue }
            var n = fy.length
            if (view === 'xy'){
                  var st = Math.max(1, Math.floor(n/20000))
                  for (var k=0;k<n;k+=st){
                        var d = Math.hypot(PX(tr.x[k]) - p.x, PY(tr.y[k]) - p.y)
                        if (d < bd){ bd = d; best = { obj:t[i], k:k, x:tr.x[k], y:tr.y[k] } }
                  }
            } else {
                  var kc = Math.round(traj_data_x(v, p.x)), w = Math.max(3, Math.ceil((v.a1 - v.a0)/v.W*6))
                  for (var k=Math.max(0, kc-w); k<=Math.min(n-1, kc+w); k++){
                        var d = Math.hypot(PX(k) - p.x, PY(fy[k]) - p.y)
                        if (d < bd){ bd = d; best = { obj:t[i], k:k, x:traj_time_at(k, n), y:fy[k] } }
                  }
            }
      }
      if (!best){ return false }
      best.color = traj_color(best.obj)
      list.push(best)
      traj_pick_refit(view)
      return true
}

function traj_pick_refit(view){
      var cfg = traj_fit_cfg(view), list = traj_picks[view]
      var xs = list.map(function(q){ return q.x }), ys = list.map(function(q){ return q.y })
      traj_pick_fit[view] = (cfg.type === 'none') ? null : fit_run(cfg.type, cfg.deg, xs, ys)
      traj_fit_refresh_info()
}

function traj_pick_color(view){                     // the curve's color if all picks are on one color
      var list = traj_picks[view]; if (!list.length){ return '#333' }
      for (var i=1;i<list.length;i++){ if (list[i].color !== list[0].color){ return '#333' } }
      return list[0].color
}

function draw_traj_picks(ctx, view, PX, PY){

      /*
      Picked mode: the picked points (ringed), and the single fit through them, solid and
      over the span of the picks.
      */

      var list = traj_picks[view]; if (!list.length){ return }
      var f = traj_pick_fit[view], col = traj_pick_color(view)
      if (f){
            var a0 = Infinity, a1 = -Infinity
            for (var i=0;i<list.length;i++){ var a = (view === 'xy') ? list[i].x : list[i].k; if (a < a0){ a0 = a } if (a > a1){ a1 = a } }
            if (view !== 'xy'){                          // reach the window edges: the fit is defined everywhere
                  var v = traj_view[view]; if (v){ a0 = Math.min(a0, v.a0); a1 = Math.max(a1, v.a1) }
            }
            var n0 = list[0].obj.traj ? ((view === 'xy') ? list[0].obj.traj.y : list[0].obj.traj[view]).length : 0
            ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.beginPath()
            for (var s=0;s<=200;s++){
                  var a = a0 + (a1 - a0)*s/200
                  var x = (view === 'xy') ? a : traj_time_at(a, n0)
                  var px = PX(a), py = PY(fit_eval(f, x))
                  if (s === 0){ ctx.moveTo(px, py) } else { ctx.lineTo(px, py) }
            }
            ctx.stroke()
            traj_fits[view].push({ fit:f, picked:true, a0:a0, a1:a1, n:n0, color:col })
      }
      for (var i=0;i<list.length;i++){
            var q = list[i], px = (view === 'xy') ? PX(q.x) : PX(q.k), py = PY(q.y)
            ctx.fillStyle = '#fff'; ctx.strokeStyle = q.color; ctx.lineWidth = 2
            ctx.beginPath(); ctx.arc(px, py, 3.5, 0, 2*Math.PI); ctx.fill(); ctx.stroke()
            ctx.strokeStyle = '#000'; ctx.lineWidth = 0.8
            ctx.beginPath(); ctx.arc(px, py, 5.5, 0, 2*Math.PI); ctx.stroke()
      }
}

function traj_fit_refresh_info(){

      /*
      Line under each graph in picked mode: the formula of the fit through the picks and its
      R², or what is still missing.
      */

      ;['xy', 'z', 'v'].forEach(function(view){
            var $i = $('#fit_info_' + view); if (!$i.length){ return }
            var cfg = traj_fit_cfg(view)
            if (cfg.type === 'none' || cfg.scope !== 'picked'){ $i.html('').hide(); return }
            var n = traj_picks[view].length, need = fit_min_pts(cfg.type, cfg.deg), f = traj_pick_fit[view]
            var txt
            if (f){ txt = fit_formula(f, view === 'xy' ? 'x' : 't', view === 'xy' ? 'y' : (view === 'z' ? 'z' : '|v|'))
                         + ' <span style="color:#888">R² = ' + f.r2.toFixed(4) + ' · ' + n + ' pts</span>' }
            else if (n < need){ txt = '<span style="color:#888">' + n + ' point(s) picked, ' + need + ' needed' + (traj_pick_on[view] ? '' : ' — press « pick »') + '</span>' }
            else { txt = '<span style="color:#c62828">no fit through these points</span>' }
            $i.html(txt).show()
      })
}

//------------------------------------------------------------------ drawing

function draw_traj_fit_time(ctx, view, obj, n, k0, k1, PX, PY, col){

      /*
      Fit line of one curve on a time graph (z(t) or |v|(t)): evaluated at the time of each
      sample, plotted at that sample's abscissa, over the fitted window only.
      */

      var f = traj_fit_curve(obj, view, k0, k1); if (!f){ return }
      var only = traj_fit_cfg(view).only
      k0 = Math.max(0, Math.floor(k0)); k1 = Math.min(n-1, Math.ceil(k1))
      var st = Math.max(1, Math.ceil((k1 - k0 + 1)/300))
      ctx.strokeStyle = col; ctx.lineWidth = only ? 1.5 : 1.2
      if (!only){ ctx.setLineDash([4,3]) }
      ctx.beginPath()
      for (var k=k0;k<=k1;k+=st){ var y = PY(fit_eval(f, traj_time_at(k, n))); if (k === k0){ ctx.moveTo(PX(k), y) } else { ctx.lineTo(PX(k), y) } }
      ctx.lineTo(PX(k1), PY(fit_eval(f, traj_time_at(k1, n))))
      ctx.stroke(); ctx.setLineDash([])
      if (!obj._ghost){ traj_fits[view].push({ fit:f, obj:obj, n:n, k0:k0, k1:k1, color:col, mass:obj.mass, radius:obj.radius }) }
}

function draw_traj_fit_xy(ctx, obj, PX, PY, col){                 // y(x) over the x range of the curve
      var tr = obj.traj, n = tr.x.length
      var f = traj_fit_curve(obj, 'xy', 0, n-1); if (!f){ return }
      var only = traj_fit_cfg('xy').only
      var x0 = Infinity, x1 = -Infinity
      for (var k=0;k<n;k+=Math.max(1, Math.ceil(n/FIT_MAX_PTS))){ if (tr.x[k] < x0){ x0 = tr.x[k] } if (tr.x[k] > x1){ x1 = tr.x[k] } }
      if (!(x1 > x0)){ return }
      ctx.strokeStyle = col; ctx.lineWidth = only ? 1.5 : 1.2
      if (!only){ ctx.setLineDash([4,3]) }
      ctx.beginPath()
      for (var s=0;s<=200;s++){ var x = x0 + (x1-x0)*s/200, px = PX(x), py = PY(fit_eval(f, x)); if (s === 0){ ctx.moveTo(px, py) } else { ctx.lineTo(px, py) } }
      ctx.stroke(); ctx.setLineDash([])
      if (!obj._ghost){ traj_fits.xy.push({ fit:f, obj:obj, x0:x0, x1:x1, color:col, mass:obj.mass, radius:obj.radius }) }
}

//------------------------------------------------------------------ hover

function traj_fit_hover(view, v, p){

      /*
      Fit lines near the cursor on graph `view` (v = traj_view[view], p = cursor in canvas px).
      Returns the tooltip HTML, or '' if none is close: then the curve hover takes over.
      */

      var list = traj_fits[view]; if (!v || !list || !list.length){ return '' }
      var THRESH = 5, hits = [], seen = {}
      for (var i=0;i<list.length;i++){
            var e = list[i], y
            if (e.picked){
                  var a = traj_data_x(v, p.x); if (a < e.a0 || a > e.a1){ continue }
                  y = traj_px_y(v, fit_eval(e.fit, view === 'xy' ? a : traj_time_at(a, e.n)))
            } else if (view === 'xy'){
                  var x = traj_data_x(v, p.x); if (x < e.x0 || x > e.x1){ continue }
                  y = traj_px_y(v, fit_eval(e.fit, x))
            } else {
                  var k = Math.round(traj_data_x(v, p.x)); if (k < e.k0 || k > e.k1){ continue }
                  y = traj_px_y(v, fit_eval(e.fit, traj_time_at(k, e.n)))
            }
            if (Math.abs(y - p.y) > THRESH){ continue }
            var f = fit_formula(e.fit, view === 'xy' ? 'x' : 't', view === 'xy' ? 'y' : (view === 'z' ? 'z' : '|v|'))
            var key = e.color + '|' + f
            if (seen[key]){ seen[key].count++; continue }
            seen[key] = { e:e, f:f, count:1 }; hits.push(seen[key])
      }
      if (!hits.length){ return '' }
      var html = ''
      for (var i=0;i<Math.min(6, hits.length);i++){
            var h = hits[i]
            html += '<div style="display:flex; align-items:center; gap:4px; white-space:nowrap">'
                  + '<span style="display:inline-block; width:9px; height:9px; border:1px solid #999; background:' + h.e.color + '"></span>'
                  + h.f + ' <span style="color:#bbb">R² = ' + h.e.fit.r2.toFixed(3) + '</span>'
                  + (h.count > 1 ? ' <span style="color:#bbb">(×' + h.count + ')</span>' : '')
                  + '</div>'
      }
      if (hits.length > 6){ html += '<div style="color:#bbb">… ' + (hits.length - 6) + ' more</div>' }
      return html
}

function show_traj_fit_tooltip(clientX, clientY, html){
      var el = document.getElementById('traj_tooltip'); if (!el){ return }
      el.innerHTML = html; el.style.display = 'block'
      var pad = 12, w = el.offsetWidth, h = el.offsetHeight
      var x = clientX + pad; if (x + w > window.innerWidth - 4){ x = clientX - pad - w }
      var y = clientY + pad; if (y + h > window.innerHeight - 4){ y = clientY - pad - h }
      el.style.left = Math.max(4, x) + 'px'; el.style.top = Math.max(4, y) + 'px'
}

//------------------------------------------------------------------ controls

function traj_fit_build_bars(){

      /*
      One row under the title of z(t), |v|(t) and x–y:
            fit [model] [degree] on [all points | picked points] [pick] [clear] [☐ fit only]
      The degree only shows for the polynomial, pick / clear only for picked points.
      */

      $('.traj_fit_bar').each(function(){
            var $b = $(this), view = $b.data('view')
            if ($b.children().length){ return }                 // idempotent
            $b.css({ display:'flex', 'flex-wrap':'wrap', 'align-items':'center', gap:'3px', margin:'0 0 3px', 'font-size':'10px', color:'#555' })
            var $type = $('<select class="fit_type" style="font-size:10px">'
                  + '<option value="none">none</option><option value="mean">mean</option><option value="linear">linear</option>'
                  + '<option value="poly">polynomial</option><option value="exp">exponential</option></select>')
                  .attr('title', 'model fitted: mean (constant), linear, polynomial (degree 2 to ' + FIT_MAX_DEG + ') or exponential a·exp(b·(x − x0)) + c')
            var $deg = $('<input type="number" class="fit_deg" min="2" max="' + FIT_MAX_DEG + '" step="1" style="width:34px; font-size:10px" title="degree of the polynomial">')
            var $scope = $('<select class="fit_scope" style="font-size:10px" title="all points: one fit per curve, over the displayed window · picked points: one fit through the points you click">'
                  + '<option value="all">all points</option><option value="picked">picked points</option></select>')
            var $pick = $('<button type="button" class="fit_pick" style="font-size:10px; cursor:pointer; padding:0 5px" title="pick mode: a click on a curve adds its nearest point, a click on a picked point removes it (the zoom is off meanwhile)">pick</button>')
            var $clear = $('<button type="button" class="fit_clear" style="font-size:10px; cursor:pointer; padding:0 5px" title="remove all the picked points">clear</button>')
            var $only = $('<label style="cursor:pointer; white-space:nowrap" title="hide the curves, keep the fits"><input type="checkbox" class="fit_only" style="margin:0 2px 0 0; vertical-align:middle">fit only</label>')
            $b.append($('<b>').text('fit'), $type, $deg, $('<span>').text('on'), $scope, $pick, $clear, $only)
            $b.find('input, select, button').on('keydown keypress keyup mousedown mouseup dblclick', function(e){ e.stopPropagation() })
            function changed(){
                  traj_fit_reset_cache(); traj_pick_refit(view); traj_fit_sync_bars()
                  if (typeof draw_trajectories === 'function'){ draw_trajectories() }
                  if (typeof save_monitoring_prefs === 'function'){ save_monitoring_prefs() }
            }
            $type.on('change', function(){ traj_fit_cfg(view).type = this.value; changed() })
            $deg.on('change', function(){ traj_fit_cfg(view).deg = parseInt(this.value, 10); changed() })
            $scope.on('change', function(){
                  traj_fit_cfg(view).scope = this.value
                  if (this.value !== 'picked'){ traj_pick_on[view] = false }
                  changed()
            })
            $only.find('input').on('change', function(){ traj_fit_cfg(view).only = this.checked; changed() })
            $pick.on('click', function(){ traj_pick_on[view] = !traj_pick_on[view]; this.blur(); traj_fit_sync_bars(); traj_fit_refresh_info() })
            $clear.on('click', function(){ this.blur(); traj_pick_clear(view); if (typeof draw_trajectories === 'function'){ draw_trajectories() } })
      })
      $('.traj_fit_info').css({ 'font-size':'10px', 'margin-top':'2px', 'white-space':'normal', 'line-height':'1.35' })
      traj_fit_sync_bars()
}

function traj_fit_sync_bars(){                  // controls <- settings (after a scene load, or a change)
      $('.traj_fit_bar').each(function(){
            var $b = $(this), view = $b.data('view'), c = traj_fit_cfg(view)
            var on = c.type !== 'none', picked = on && c.scope === 'picked'
            $b.find('.fit_type').val(c.type)
            $b.find('.fit_deg').val(c.deg).toggle(c.type === 'poly')
            $b.find('.fit_scope').val(c.scope).prop('disabled', !on)
            $b.find('.fit_pick').toggle(picked).css({ 'font-weight': traj_pick_on[view] ? 'bold' : 'normal', background: traj_pick_on[view] ? '#cfe3ff' : '' })
            $b.find('.fit_clear').toggle(picked)
            $b.find('.fit_only').prop('checked', c.only).prop('disabled', !on)
            var cv = document.getElementById({ xy:'traj_canvas', z:'z_canvas', v:'v_canvas' }[view])
            if (cv){ cv.style.cursor = (picked && traj_pick_on[view]) ? 'crosshair' : '' }
      })
      traj_fit_refresh_info()
}
