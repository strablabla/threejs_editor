// ===================== Experiment: the same run repeated, the runs overlaid =====================
//
// Parameters panel, Experiment tab: a duration (sim time) and a number of runs. Start
// keeps the scene as it is at that moment; each run starts again from it, with the
// initial speeds drawn again when « Random » is checked (Initialisation > Speed: otherwise
// the runs would all be the same), and lasts the duration. At its end the speeds and
// altitudes of the moving objects are kept, with their colours, and so are the curves of
// the monitoring windows (trajectories x-y, z(t), MSD, |v|(t), energy). With « overlay the
// runs » checked (exp_overlay), every window draws the kept runs under the new one: the
// histograms one outline per run and their mean, the curves faded in their own colour.
// Unchecked, each run starts on blank graphs.
//
// The runs follow each other without a pause: the run -> pause edge saves a figure in
// the report's library (animate_physics), only the last one does. The windows' own
// observation chronos are put aside meanwhile, else they would pause the first run.

var exp_state = null          // running experiment: { snapshot, run, chrono } or null
var exp_runs = []             // kept runs: [{ v:[|v|], vc:[colour], z:[z], zc:[colour],
                              //               traj:[ghost objects], t:[sim times], energy:{tot,kin,pot} }]
var exp_runs_scene = null     // the scene they belong to (not drawn over another one)

var EXP_COLORS = ['#1e88e5', '#e53935', '#43a047', '#fb8c00', '#8e24aa', '#00acc1',
                  '#6d4c41', '#d81b60', '#7cb342', '#3949ab']

function exp_color(k){ return EXP_COLORS[k % EXP_COLORS.length] }

function exp_scene_key(){ return (typeof scene !== 'undefined' && scene && scene.name) || '' }

// The kept runs to draw: those of THIS scene (not over another one), when overlaid.
function exp_visible_runs(){ return (exp_overlay && exp_runs_scene === exp_scene_key()) ? exp_runs : [] }

// One run's values for a histogram, filtered by its colour select ('all' or '#rrggbb').
function exp_run_values(run, kind, filter){
      var vals = run[kind], cols = run[kind + 'c'], out = []
      for (var i=0;i<vals.length;i++){ if (filter === 'all' || cols[i] === filter){ out.push(vals[i]) } }
      return out
}

function exp_capture(){                                   // the end of a run: speeds and altitudes
      var run = { v:[], vc:[], z:[], zc:[] }
      var a = velocity_objects()
      for (var i=0;i<a.length;i++){ run.v.push(Math.sqrt(a[i].speed.dot(a[i].speed))); run.vc.push(obj_hex(a[i])) }
      var b = altitude_objects()
      for (var j=0;j<b.length;j++){ run.z.push(b[j].position.z); run.zc.push(obj_hex(b[j])) }
      // The curves of the trajectories window: a copy of each tracked object's record, as a
      // « ghost » object that draw_trajectories takes with the live ones (traj_color: _ghost).
      run.traj = []
      var tr = tracked_objects()
      for (var k=0;k<tr.length;k++){
            var o = tr[k], c = o.traj; if (!c || !c.x.length){ continue }
            var copy = {}
            for (var key in c){ copy[key] = Array.isArray(c[key]) ? c[key].slice() : c[key] }
            run.traj.push({ traj:copy, _ghost:exp_fade(obj_hex(o)), mass:o.mass, radius:o.radius })
      }
      run.t = traj_t.slice()
      run.energy = { tot:energy_hist.tot.slice(), kin:energy_hist.kin.slice(), pot:energy_hist.pot.slice() }
      exp_runs.push(run)
}

function exp_fade(hex){                                   // '#rrggbb' -> the same colour, faded
      var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '')
      if (!m){ return 'rgba(120,120,120,0.35)' }
      return 'rgba(' + parseInt(m[1],16) + ',' + parseInt(m[2],16) + ',' + parseInt(m[3],16) + ',0.35)'
}

// Ghost objects of the kept runs, for draw_trajectories.
function exp_traj_ghosts(){
      var runs = exp_visible_runs(), out = []
      for (var r=0;r<runs.length;r++){ if (runs[r].traj){ out = out.concat(runs[r].traj) } }
      return out
}

// The longest time table of the kept runs (the time axis of z(t), MSD, |v|(t) when a kept
// run is longer than the one going on).
function exp_longest_t(){
      var runs = exp_visible_runs(), best = null
      for (var r=0;r<runs.length;r++){ if (runs[r].t && (!best || runs[r].t.length > best.length)){ best = runs[r].t } }
      return best
}

function exp_restore(){                                   // back to the state kept at Start
      var data = JSON.parse(exp_state.snapshot)
      var gx = ground_size_x, gy = ground_size_y          // the ground as it is now (it may have been resized during the runs)
      clear_scene_local()
      load_scene(data)
      set_ground_size(gx, gy)                             // the snapshot has no _dynamics: load_scene put the default ground back
      if (random_initial_speed && typeof reinitialize_speeds === 'function'){ reinitialize_speeds() }
      sim_time = 0                                        // the plots' clock restarts with the run
      traj_t = []
      var t = acquired_objects(); for (var i=0;i<t.length;i++){ reset_trajectory(t[i]) }
      energy_hist = { tot: [], kin: [], pot: [] }         // each run's energy curve starts at the left edge
}

function experiment_start(){
      if (!(exp_duration > 0)){ return 'set the duration of a run first' }
      if (!(exp_repeats >= 1)){ return 'set the number of runs first' }
      var snap = get_scene_data()
      delete snap._dynamics                               // the settings stay as they are now
      delete snap.scene_name                              // nor rename / rebind the report at each run
      exp_state = { snapshot: JSON.stringify(snap), run: 1, chrono: $.extend({}, mon_chrono) }
      for (var w in mon_chrono){ mon_chrono[w] = null }   // the windows' chronos would pause the run
      exp_runs = []; exp_runs_scene = exp_scene_key()
      exp_restore()
      scene_animation_ok = true
      if (typeof color_toggle === 'function'){ color_toggle('scene_animation_ok') }
      exp_update_status()
      return null
}

function experiment_stop(message){
      if (!exp_state){ return }
      for (var w in exp_state.chrono){ mon_chrono[w] = exp_state.chrono[w] }
      exp_state = null
      scene_animation_ok = false
      if (typeof color_toggle === 'function'){ color_toggle('scene_animation_ok') }
      if (typeof mon_update_chrono_display === 'function'){ mon_update_chrono_display() }
      exp_update_status(message)
}

function experiment_tick(){                               // each frame, after sim_time advances
      if (!exp_state){ return }
      if (exp_duration > 0 && sim_time >= exp_duration){
            exp_capture()
            if (exp_state.run >= exp_repeats){
                  var n = exp_runs.length
                  experiment_stop('done: ' + n + ' run' + (n > 1 ? 's' : ''))
                  if (typeof scene_toast === 'function'){ scene_toast('experiment done') }
                  return
            }
            exp_state.run += 1
            exp_restore()
      }
      exp_update_status()
}

function experiment_clear_runs(){
      exp_runs = []
      exp_update_status()
}

var _exp_status_last = ''
function exp_update_status(message){                      // the Experiment tab's progress line
      var el = document.getElementById('exp_status'); if (!el){ return }
      var txt
      if (exp_state){
            txt = 'run ' + exp_state.run + ' / ' + exp_repeats + ' — ' + mon_fmt_hms(Math.max(0, exp_duration - sim_time)) + ' left'
      } else {
            var kept = (exp_runs_scene === exp_scene_key()) ? exp_runs.length : 0
            txt = (message ? message + ' — ' : '') + (!kept ? 'no run kept'
                  : kept + ' run' + (kept > 1 ? 's' : '') + ' kept' + (exp_overlay ? ', overlaid' : ' (not shown: overlay unchecked)'))
      }
      if (txt !== _exp_status_last){ el.textContent = txt; _exp_status_last = txt }
      $('#exp_start').text(exp_state ? '■ Stop' : '▶ Start')
      $('#exp_clear').prop('disabled', !!exp_state || !(exp_runs_scene === exp_scene_key() && exp_runs.length))
}

// ---- Drawing the kept runs over a histogram ----
// bins(values) -> counts over the histogram's own window, so the runs and the live bars
// share the axes. Each run is an outline, in its colour; their mean a thick black one.
function exp_hist_series(kind, filter, nbins, lo, hi){
      var runs = exp_visible_runs(), out = []
      for (var r=0;r<runs.length;r++){
            var vals = exp_run_values(runs[r], kind, filter), bins = new Array(nbins).fill(0)
            for (var k=0;k<vals.length;k++){
                  var x = vals[k]; if (x < lo || x > hi){ continue }
                  var b = Math.floor((x - lo) / (hi - lo) * nbins); if (b >= nbins){ b = nbins - 1 } if (b < 0){ b = 0 }
                  bins[b]++
            }
            out.push(bins)
      }
      return out
}

function exp_mean(series){
      if (series.length < 2){ return null }
      var m = new Array(series[0].length).fill(0)
      for (var r=0;r<series.length;r++){ for (var b=0;b<m.length;b++){ m[b] += series[r][b] / series.length } }
      return m
}

function exp_range(kind, filter){                         // min / max over the kept runs
      var runs = exp_visible_runs(), lo = Infinity, hi = -Infinity
      for (var r=0;r<runs.length;r++){
            var vals = exp_run_values(runs[r], kind, filter)
            for (var k=0;k<vals.length;k++){ if (vals[k] < lo){ lo = vals[k] } if (vals[k] > hi){ hi = vals[k] } }
      }
      return { lo:lo, hi:hi }
}

// Outline of one histogram. horizontal = bars along X (velocity: bins along X, counts up);
// vertical = bars along Y (altitude: bins upward, counts to the right). at(b, count) -> [x, y]
// of the bar's outer edge at the start / end of bin b.
function exp_draw_outline(ctx, bins, color, width, edge){
      ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath()
      for (var b=0;b<bins.length;b++){
            var p0 = edge(b, bins[b], 0), p1 = edge(b, bins[b], 1)
            if (b === 0){ ctx.moveTo(p0[0], p0[1]) } else { ctx.lineTo(p0[0], p0[1]) }
            ctx.lineTo(p1[0], p1[1])
      }
      ctx.stroke()
}

function exp_draw_runs(ctx, series, edge){
      if (!series.length){ return }
      ctx.save()
      ctx.globalAlpha = series.length > 10 ? 0.45 : 0.8
      for (var r=0;r<series.length;r++){ exp_draw_outline(ctx, series[r], exp_color(r), 1.2, edge) }
      ctx.globalAlpha = 1
      var m = exp_mean(series)
      if (m){ exp_draw_outline(ctx, m, '#000', 2.2, edge) }
      ctx.restore()
}

function exp_legend(ctx, x, y, n){                        // "runs: n (— mean)" under the N = ... readout
      if (!n){ return }
      ctx.save()
      ctx.font = '10px sans-serif'; ctx.fillStyle = '#555'; ctx.textAlign = 'right'; ctx.textBaseline = 'top'
      ctx.fillText(n + ' run' + (n > 1 ? 's' : '') + (n > 1 ? ', black = mean' : ''), x, y)
      ctx.restore()
}
