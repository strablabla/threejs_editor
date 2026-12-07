/*

Player mode: the page of a scene exported as a web page (web_export.py).

The exported page is the editor itself, rendered with player=True and made
self-contained: every script, style and texture is inside it, and the scene is
in PLAYER (written by web_export.py just before this file). There is no server:

- textures are read from PLAYER.assets (data: URLs) instead of static/upload/;
- the socket is a stand-in that hands PLAYER.scene to init() as the server
  would, and drops what the editor sends (auto-saves);
- requests ($.ajax, fetch) fail at once, quietly: reports, saving, the Python
  fit of the altitude profile are not available;
- editing is off (creating, dragging, right-click menus, keyboard shortcuts):
  the camera moves with the mouse, the Parameters panel works, and the bar at
  the top left starts / pauses the physics and starts the scene over.

PLAYER.ui holds what the editor showed when exporting: camera, Parameters
panel open or not and on which tab, physics running or not. The monitoring
graphs come back by themselves, from the scene's _dynamics.

*/

var PLAYER_MODE = true

;(function(){

      // ------------------------------------------------ textures from the page
      var BLANK = 'static/upload/Blank.jpg'
      function asset(url){
            var key = String(url).replace(/^(\.\.\/|\.\/|\/)+/, '')
            return PLAYER.assets[key] || PLAYER.assets[BLANK]
      }
      var load = THREE.ImageUtils.loadTexture
      THREE.ImageUtils.loadTexture = function(url, mapping, onLoad, onError){
            return load.call(THREE.ImageUtils, asset(url), mapping, onLoad, onError)
      }

      // ------------------------------------------------ no server
      $.ajax = function(){
            var d = $.Deferred()
            d.reject({ status: 0, responseJSON: { error: 'not available in an exported page' } }, 'error',
                     'not available in an exported page')
            var p = d.promise()
            p.abort = function(){}
            return p
      }
      window.fetch = function(){ return Promise.reject(new Error('not available in an exported page')) }

})()

function player_socket(){

      /*
      Stand-in for the socket.io connection: gives the scene to init() as the
      server does ('server_pos'), once the page is built.
      */

      return {
            emit: function(){},
            on: function(ev, cb){
                  if (ev !== 'server_pos'){ return }
                  // Once the whole page is there, as with the server, whose answer comes after:
                  // init() runs while the panels below it are not yet in the page.
                  function go(){
                        cb(JSON.parse(JSON.stringify(PLAYER.scene)))
                        player_ready()
                  }
                  if (document.readyState === 'complete'){ setTimeout(go, 0) }
                  else { window.addEventListener('load', function(){ setTimeout(go, 0) }) }
            }
      }

}

function player_editing_off(){

      /*
      Removes the editor's mouse handlers from the 3D view, and stops the
      right-click menus, the double-click (altitude mode) and the keyboard
      shortcuts before they reach the editor. The camera (TrackballControls,
      listening on the document) keeps working.
      */

      var el = renderer.domElement
      el.removeEventListener('mousemove', onDocumentMouseMove, false)
      el.removeEventListener('mousedown', onDocumentMouseDown, false)
      el.removeEventListener('mouseup', onDocumentMouseUp, false)
      el.removeEventListener('mousedown', mouse_create_object_or_action, false)
      el.removeEventListener('mouseup', give_infos, false)
      el.removeEventListener('mouseup', emit_infos_scene, false)
      if (typeof vdrag_dblclick === 'function'){ el.removeEventListener('dblclick', vdrag_dblclick, false) }

      window.addEventListener('contextmenu', function(e){
            if (e.target === el){ e.preventDefault(); e.stopImmediatePropagation() }
      }, true)
      window.addEventListener('dblclick', function(e){
            if (e.target === el){ e.stopImmediatePropagation() }
      }, true)
      window.addEventListener('keydown', function(e){
            var t = e.target, tag = (t && t.tagName || '').toLowerCase()
            if (tag === 'input' || tag === 'textarea' || tag === 'select' || (t && t.isContentEditable)){ return }
            e.stopImmediatePropagation()
            if (e.key === ' ' || e.key === 'x' || e.key === 'X'){ e.preventDefault(); player_play(!scene_animation_ok) }
      }, true)

}

function player_play(on){

      scene_animation_ok = !!on
      prevTime = performance.now()               // no jump for the time spent paused
      $('#player_play').html(on ? '&#10074;&#10074;' : '&#9654;')
                       .attr('title', on ? 'Pause (space)' : 'Start the physics (space)')

}

function player_bar(){

      /*
      Start / pause and start over, at the place of the editor's first icons.
      */

      var $nav = $('.navig')
      $('<div class="menu player_btn" id="player_play" style="left:25px"></div>')
            .on('click', function(){ player_play(!scene_animation_ok) }).appendTo($nav)
      $('<div class="menu player_btn" id="player_reset" style="left:75px" title="Start the scene over">&#8634;</div>')
            .on('click', function(){ location.reload() }).appendTo($nav)
      $('#interaction').css('left', '125px')

}

function player_ready(){

      /*
      Once the scene is loaded: the editor turned into a player, and the view
      the editor had when exporting.
      */

      var ui = PLAYER.ui || {}
      player_editing_off()
      player_bar()
      if (ui.camera){
            var c = ui.camera
            camera.position.set(c.position.x, c.position.y, c.position.z)
            camera.up.set(c.up.x, c.up.y, c.up.z)
            controls.target.set(c.target.x, c.target.y, c.target.z)
            camera.lookAt(controls.target)
      }
      if (ui.params_open){
            $('#interaction').click()                  // as a click on its icon: opened under it
            if (ui.params_tab){ $('.panel_interaction .dyn_tab_btn[data-tab="' + ui.params_tab + '"]').click() }
      }
      player_play(!!ui.running)
      if (PLAYER.title){ document.title = PLAYER.title }

}
