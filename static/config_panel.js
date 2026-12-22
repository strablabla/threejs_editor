// ============================================
// CONFIG EDITOR - Opens with Ctrl+Shift+C
// ============================================
//
// The server settings (app_config.py), read and saved through /config into
// config.json. Saved with the Save button, or on closing if something changed.
//
// Built like the debug panel (debug_panel.js): a shadow root, out of reach of
// the page's stylesheets, and keys and mouse events kept from the editor's own
// handlers (Ctrl+C alone copies the selected objects).

(function() {

    var host = null, shadow = null, loaded = null, dirty = false;

    var CSS = `
        .overlay {
            all: initial;
            position: fixed; inset: 0;
            display: flex; justify-content: center; align-items: center;
            background: rgba(0, 0, 0, 0.6);
            font: 14px/1.4 Arial, sans-serif; color: #222;
        }
        .panel {
            background: white; border-radius: 8px;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.3);
            width: min(640px, 92vw); max-height: 86vh; overflow: auto;
            padding: 18px 22px; box-sizing: border-box; outline: none;
        }
        .header { display: flex; justify-content: space-between; align-items: center; }
        h3 { margin: 0; font-size: 20px; font-weight: bold; }
        h4 { margin: 14px 0 6px; font-size: 15px; }
        .hint { font-size: 12px; color: #777; margin: 2px 0 6px; }
        .row { display: flex; align-items: center; gap: 10px; margin: 10px 0 2px; }
        .row label { flex: 1; }
        .note { font-size: 12px; color: #777; margin: 0 0 4px; }
        .env { font-size: 12px; color: #c62828; margin: 0 0 4px; }
        input[type=number] { width: 80px; font: inherit; padding: 3px 6px; }
        input[type=checkbox] { width: 16px; height: 16px; }
        select { font: inherit; padding: 3px 6px; }
        .bar { display: flex; align-items: center; gap: 8px; margin-top: 16px; }
        .spacer { flex: 1; }
        .status { font-size: 13px; }
        .status.err { color: #c62828; }
        .status.ok { color: #2e7d32; }
        button { font: inherit; cursor: pointer; border: 1px solid #bbb; border-radius: 4px;
                 background: white; color: #333; padding: 5px 14px; }
        button:hover { background: #eee; }
        button.save { background: #2196F3; border-color: #2196F3; color: white; }
        .close { border: 2px solid black; border-radius: 50%; width: 30px; height: 30px; padding: 0;
                 color: black; font-size: 18px; font-weight: bold; line-height: 1; }
    `;

    var HTML =
        '<div class="overlay"><div class="panel" tabindex="-1">' +
        '  <div class="header"><h3>Config Editor</h3><button class="close" title="Close (Esc)">×</button></div>' +
        '  <div class="hint">Ctrl+Shift+C or Esc to close; changes are saved on closing. Kept in config.json.</div>' +
        '  <h4>Server</h4>' +
        '  <div class="row"><label for="idle">Stop the server after the last page closed (s, 0 = never)</label>' +
        '    <input type="number" id="idle" min="0" max="86400" step="1"></div>' +
        '  <div class="note">Applies at once. When started from the shortcut the server has no window:' +
        '    with 0 it keeps port 5000 until stopped.</div>' +
        '  <div class="env" data-env="idle_shutdown_sec"></div>' +
        '  <div class="row"><label for="open">Open a page when the server starts</label>' +
        '    <input type="checkbox" id="open"></div>' +
        '  <div class="env" data-env="open_browser"></div>' +
        '  <div class="row"><label for="browser">Browser</label>' +
        '    <select id="browser"><option value="chrome">Chrome (else the default one)</option>' +
        '    <option value="default">Default browser</option></select></div>' +
        '  <div class="note">These two apply at the next start.</div>' +
        '  <div class="bar"><button class="defaults">Defaults</button><span class="status"></span>' +
        '    <span class="spacer"></span><button class="save">Save</button></div>' +
        '</div></div>';

    function $(sel) { return shadow.querySelector(sel) }
    function isOpen() { return host && host.style.display !== 'none' }

    function status(text, cls) {
        var s = $('.status');
        s.textContent = text || '';
        s.className = 'status' + (cls ? ' ' + cls : '');
    }

    function fill(values) {
        $('#idle').value = values.idle_shutdown_sec;
        $('#open').checked = !!values.open_browser;
        $('#browser').value = values.browser;
        dirty = false;
    }

    function form() {
        return {
            idle_shutdown_sec: Number($('#idle').value),
            open_browser: $('#open').checked,
            browser: $('#browser').value
        };
    }

    function showOverrides(data) {
        shadow.querySelectorAll('[data-env]').forEach(function(el) {
            var key = el.getAttribute('data-env'), name = data.overridden[key];
            el.textContent = name ? 'Set by the environment variable ' + name +
                ' (now ' + data.effective[key] + '): the value here is saved but not used.' : '';
        });
    }

    function request(method, body) {
        return fetch('/config', {
            method: method,
            headers: body ? { 'Content-Type': 'application/json' } : {},
            body: body ? JSON.stringify(body) : undefined
        }).then(function(r) {
            return r.json().then(function(data) {
                if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
                return data;
            });
        });
    }

    function load() {
        status('Loading…');
        request('GET').then(function(data) {
            loaded = data;
            fill(data.saved);
            showOverrides(data);
            status('');
        }).catch(function(e) { status('Not loaded: ' + e.message, 'err') });
    }

    function save() {
        var values = form();
        if (!(values.idle_shutdown_sec >= 0)) {           // also catches an empty field (NaN)
            status('The delay must be a number of seconds, 0 or more', 'err');
            return Promise.reject();
        }
        status('Saving…');
        return request('POST', values).then(function(data) {
            loaded = data;
            fill(data.saved);
            showOverrides(data);
            status('Saved', 'ok');
        }).catch(function(e) {
            status('Not saved: ' + e.message, 'err');
            throw e;
        });
    }

    function create() {
        host = document.createElement('div');
        host.id = 'config-panel';
        host.style.cssText = 'position: fixed; inset: 0; z-index: 100001; display: none; margin: 0; padding: 0;';
        shadow = host.attachShadow({ mode: 'open' });
        shadow.innerHTML = '<style>' + CSS + '</style>' + HTML;
        document.body.appendChild(host);

        $('.close').addEventListener('click', close);
        $('.overlay').addEventListener('click', function(e) { if (e.target === $('.overlay')) close() });
        $('.save').addEventListener('click', function() { save().catch(function() {}) });
        $('.defaults').addEventListener('click', function() {
            if (!loaded) return;
            fill(loaded.defaults);
            dirty = true;
            status('Defaults shown: Save to keep them');
        });
        ['#idle', '#open', '#browser'].forEach(function(sel) {
            $(sel).addEventListener('input', function() { dirty = true; status('') });
            $(sel).addEventListener('change', function() { dirty = true });
        });
        ['keydown', 'keypress', 'keyup', 'mousedown', 'mouseup', 'mousemove', 'click',
         'dblclick', 'contextmenu', 'wheel'].forEach(function(type) {
            host.addEventListener(type, function(e) { e.stopPropagation() });
        });
    }

    function open() {
        if (!host) create();
        host.style.display = 'block';
        load();
        $('.panel').focus();
    }

    // Saves first if something changed; stays open if the save fails.
    function close() {
        if (!host) return;
        if (!dirty) { host.style.display = 'none'; return }
        save().then(function() { host.style.display = 'none' }).catch(function() {});
    }

    // In the capture phase, ahead of the editor's Ctrl+C (copy) in keys.js.
    document.addEventListener('keydown', function(e) {
        if (e.ctrlKey && e.shiftKey && !e.altKey && (e.key === 'C' || e.key === 'c')) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (isOpen()) close(); else open();
        } else if (e.key === 'Escape' && isOpen()) {
            e.stopPropagation();
            close();
        }
    }, true);

})();
