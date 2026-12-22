#!/usr/bin/env python
'''
Server.
threaded = True in app.run for not blocking communication with SSE.
Integration of annyang.js for speech recognition(need a web connection).
This interface uses SocketIO. Directly inspired from Michael Grinberg.
ATTENTION !!!! pour faire connection avec pyserial faire "sudo $HOME/anaconda/bin/python run.py"
'''

# Set this variable to "threading", "eventlet" or "gevent" to test the
# different async modes, or leave it set to None for the application to choose
# the best option based on available packages.

import eventlet
eventlet.monkey_patch()
#################
import server_log
import scene_archive
import web_export
import app_config
server_log.capture()      # first of all: every line, for the debug panel (Ctrl+Shift+D)
import os, sys, time, json, glob, math
opd, opb = os.path.dirname, os.path.basename
import shutil as sh
import webbrowser, subprocess
from urllib.request import urlopen
from urllib.error import URLError
sys.path.append('/usr/lib/python2.7/dist-packages')
from threading import Thread
import flask
from flask import Flask, render_template, session, request
from flask_socketio import SocketIO, emit
from time import sleep
import serial
from datetime import datetime
import platform
platf = platform.system()

app = Flask(__name__, static_url_path = '/static')
app.config['SECRET_KEY'] = 'secret!'
app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 0   # pas de cache navigateur des statiques (JS/CSS) -> toujours la derniere version
socketio = SocketIO(app) #, async_mode=async_mode
server_log.attach(socketio)
thread = None

@app.after_request
def add_no_cache_headers(resp):
    # Empeche la mise en cache : evite de servir d'anciens JS/CSS/templates apres modification.
    resp.headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, max-age=0'
    resp.headers['Pragma'] = 'no-cache'
    resp.headers['Expires'] = '0'
    return resp

try:
    if platf == 'Darwin':
        ser = serial.Serial('/dev/tty.usbmodem3A22', 115200, timeout=1)    # Establish serial connection.
    else:
        ser = serial.Serial('/dev/ttyACM0', 115200, timeout=1)             # Establish serial connection.
        print('serial connection established !! ')
except:
    print("no serial connection")

# ---------- Stop once the last tab is gone ----------
# Started from the shortcut the server has no window to close: it would stay on
# for ever, holding port 5000. It stops idle_shutdown_sec seconds after the
# last page left (default 120 s, 0 = never, the container's setting). The delay
# covers a reload; nothing is armed before a first page has connected.
# The settings come from config.json (config editor, Ctrl+Shift+C), the
# environment variables first: see app_config.py.
config_saved = app_config.read_file()                     # what config.json holds
CONFIG = app_config.effective(config_saved)               # what the server uses
pages = set()                                             # socket ids on /pos
idle_countdown = 0                                        # only the last one started may stop

def stop_if_still_idle(countdown):
    delay = CONFIG['idle_shutdown_sec']
    sleep(delay)
    if countdown == idle_countdown and not pages and CONFIG['idle_shutdown_sec'] > 0:
        print('No page left for {:g} s: stopping the server.'.format(delay))
        os._exit(0)

@socketio.on('connect', namespace='/pos')
def page_connected():
    pages.add(request.sid)

@socketio.on('disconnect', namespace='/pos')
def page_disconnected():
    global idle_countdown
    pages.discard(request.sid)
    if not pages and CONFIG['idle_shutdown_sec'] > 0:
        idle_countdown += 1
        socketio.start_background_task(stop_if_still_idle, idle_countdown)

@socketio.on('message', namespace='/pos')
def receive(message):
    '''
    Retrieve the json from the client and write it in static/pos.json..
    '''

    print("infos are {0} ".format(message))
    date = datetime.now().strftime('%Y-%m-%d-%H-%M')
    if os.path.exists('static/pos.json'):                   # sauvegarde de l'etat precedent (si deja present)
        with open('static/pos.json', 'r') as f:
            with open('static/old/pos_{}.json'.format(date), 'w') as g:
                g.write(f.read())

    with open('static/pos.json', 'w') as f:                 # etat de travail courant (auto-save a chaque mouseup)
        f.write(str(message))
    g = json.loads(message)
    archive_name = (g.get('_archive') or '').strip()        # archivage UNIQUEMENT sur sauvegarde explicite (Save as)
    if archive_name and archive_name != 'None':             # -> les scenes nommees restent figees a l'etat sauvegarde
        dst = 'static/scenes/{}.json'.format(archive_name)
        if not g.get('_folder') and os.path.exists(dst):    # re-saving: keep the virtual folder the client didn't resend
            try:
                with open(dst, 'r') as h:
                    prev = (json.load(h).get('_folder') or '').strip().strip('/')
                if prev:
                    g['_folder'] = prev
            except (ValueError, OSError):
                pass
        with open(dst, 'w') as h:
            json.dump(g, h)                                 # dump g (may carry the preserved _folder), not the raw message
        _folder_cache.pop(dst, None)

@socketio.on('begin', namespace='/pos')
def receive(begin):
    '''
    begin the communication and send the initial positions..
    '''

    print("position x is {0} ".format(begin))
    if os.path.exists('static/pos.json'):
        with open('static/pos.json','r') as f:
            data = json.load(f)
    else:
        data = {}                                           # depot frais : pas d'etat de travail -> scene vide
    socketio.emit('server_pos', data, namespace='/pos')

def accelero(ser):
    '''
    Retrieve the accelerometer value and return it..
    '''

    l = ser.readline()
    return l

@app.route('/upload_file', methods=['GET', 'POST'])
def upload_file(debug=1):
    '''
    Upload the datasets from the Dropzone with the same tree structure and make the processing list.
    '''

    print('uploading !!! ')
    if request.method == 'POST':
        print("method is POST")
        for f in request.files.getlist('file'):                   # retrieves files names
            folder_file_path = request.form.get('fullPath')
            file_name = request.form.get('name')
            print("#####################")
            print("full_path ",folder_file_path)
            print("file_name ",file_name)
            print("#####################")
            if folder_file_path :
                if debug>0: print("Server side, full_path are ", folder_file_path)
                full_path = os.path.join('static', 'upload', folder_file_path)
                try:
                    os.makedirs(os.path.dirname(full_path))    # Makes folder
                except:
                    print("folder yet exists")
                f.save(full_path)                          # Save locally the file in the folder upload
                if debug>0: print("###################### Saved file {0} !!!! ".format(full_path))
            elif file_name:
                print("in file_name")
                full_path = os.path.join('static', 'upload', file_name)
                print("fullpath for name is ", full_path)
                f.save(full_path)

    #print("####### On the point to scan UPLOADED_PATH !!!")
    return render_template('create_3d.html')

# --- Virtual folders --------------------------------------------------------
# The scenes stay FLAT on disk (static/scenes/*.json). Their place in the tree is
# a virtual path stored INSIDE each scene JSON under the special key '_folder'
# (e.g. "Thermo/atmo") -- same convention as '_dynamics'/'_archive'. Reading that
# field means parsing the scene file, and scenes are big (up to ~1.3 MB), so the
# folder is cached per file mtime: the 18 MB of scenes are parsed once, not on
# every dropdown refresh.
_folder_cache = {}                         # path -> (mtime, folder)

def _scene_folder(path):
    '''Virtual folder of a scene file, cached by mtime (''=root/ungrouped).'''
    try:
        mt = os.path.getmtime(path)
    except OSError:
        return ''
    cached = _folder_cache.get(path)
    if cached and cached[0] == mt:
        return cached[1]
    folder = ''
    try:
        with open(path, 'r') as f:
            folder = (json.load(f).get('_folder') or '').strip().strip('/')
    except (ValueError, OSError):
        folder = ''
    _folder_cache[path] = (mt, folder)
    return folder

@app.route('/scenes')
def list_scenes():
    '''
    Return the saved named scenes as [{name, folder}] (folder = virtual path,
    '' = root). Files stay flat in static/scenes/; folder is read from '_folder'.
    '''
    out = []
    for path in glob.glob('static/scenes/*.json'):
        name = opb(path)[:-5]              # strip the .json extension
        if name.strip():                   # skip the empty-named archive
            try:
                mtime = os.path.getmtime(path)
            except OSError:
                mtime = 0
            out.append({'name': name, 'folder': _scene_folder(path), 'mtime': mtime})
    out.sort(key=lambda s: s['name'].lower())
    return flask.jsonify(out)

@app.route('/scene_set_folder/<path:name>', methods=['POST'])
def set_scene_folder(name):
    '''
    File a scene into a virtual folder: write/update its '_folder' key in place
    (source of truth, travels with the file). folder='' -> back to the root.
    '''
    folder = (flask.request.values.get('folder') or '').strip().strip('/')
    path = os.path.join('static', 'scenes', name + '.json')
    if not os.path.exists(path):
        return flask.jsonify({'error': 'scene not found'}), 404
    try:
        with open(path, 'r') as f:
            data = json.load(f)
    except ValueError:
        return flask.jsonify({'error': 'corrupted scene'}), 500
    if folder:
        data['_folder'] = folder
    else:
        data.pop('_folder', None)          # empty -> ungrouped, don't keep a stale key
    with open(path, 'w') as f:
        json.dump(data, f)
    _folder_cache.pop(path, None)          # invalidate (mtime changed anyway)
    return flask.jsonify({'ok': True, 'name': name, 'folder': folder})

# ---- Empty virtual folders -------------------------------------------------
# A folder normally EXISTS only because a scene claims it ('_folder'). To let the
# user create a folder (or sub-folder) before filing anything into it, the extra
# (still empty) paths are kept in a small side file; /scenes stays the source of
# truth for the folders that do hold scenes, and the client merges both lists.
_FOLDERS_FILE = os.path.join('static', 'scene_folders.json')   # NOT in static/scenes/: that glob lists the scenes

def _clean_folder(p):
    return (p or '').strip().strip('/')

def _read_extra_folders():
    try:
        with open(_FOLDERS_FILE, 'r') as f:
            data = json.load(f)
    except (OSError, IOError, ValueError):
        return []
    if not isinstance(data, list):
        return []
    return sorted(set(_clean_folder(p) for p in data if _clean_folder(p)))

def _write_extra_folders(paths):
    paths = sorted(set(_clean_folder(p) for p in paths if _clean_folder(p)))
    d = opd(_FOLDERS_FILE)
    if d and not os.path.isdir(d):
        os.makedirs(d)
    with open(_FOLDERS_FILE, 'w') as f:
        json.dump(paths, f)
    return paths

@app.route('/folders')
def list_folders():
    '''Virtual folders declared empty (no scene inside yet).'''
    return flask.jsonify(_read_extra_folders())

@app.route('/folder_add', methods=['POST'])
def add_folder():
    '''Create an empty virtual folder (its ancestors are created along with it).'''
    folder = _clean_folder(flask.request.values.get('folder'))
    if not folder:
        return flask.jsonify({'error': 'empty path'}), 400
    paths, acc = _read_extra_folders(), ''
    for seg in folder.split('/'):
        seg = seg.strip()
        if not seg:
            continue
        acc = acc + '/' + seg if acc else seg
        paths.append(acc)
    return flask.jsonify({'ok': True, 'folders': _write_extra_folders(paths)})

@app.route('/folder_delete', methods=['POST'])
def delete_folder():
    '''Forget an empty virtual folder and its sub-folders (scenes are untouched).'''
    folder = _clean_folder(flask.request.values.get('folder'))
    if not folder:
        return flask.jsonify({'error': 'empty path'}), 400
    kept = [p for p in _read_extra_folders()
            if p != folder and not p.startswith(folder + '/')]
    return flask.jsonify({'ok': True, 'folders': _write_extra_folders(kept)})

@app.route('/folder_rename', methods=['POST'])
def rename_folder():
    '''Re-prefix the empty folders when their parent is renamed (cf. _rename_folder).'''
    old = _clean_folder(flask.request.values.get('old'))
    new = _clean_folder(flask.request.values.get('new'))
    if not old or not new:
        return flask.jsonify({'error': 'empty path'}), 400
    out = []
    for p in _read_extra_folders():
        if p == old or p.startswith(old + '/'):
            out.append(new + p[len(old):])
        else:
            out.append(p)
    return flask.jsonify({'ok': True, 'folders': _write_extra_folders(out)})

@app.route('/eval_fit', methods=['POST'])
def eval_fit():
    '''
    Evalue une expression Python de z (ajustement manuel de la distribution d'altitude).
    Renvoie la courbe echantillonnee sur [zmin, zmax]. Namespace restreint (math + z),
    pas de builtins -> usage local scientifique.
    '''
    data = request.get_json(force=True, silent=True) or {}
    expr = str(data.get('expr', '')).strip()
    try:
        zmin = float(data.get('zmin', 0.0)); zmax = float(data.get('zmax', 1.0))
        n = int(data.get('n', 120))
    except (TypeError, ValueError):
        return flask.jsonify({'ok': False, 'error': 'bornes invalides'})
    if not expr:
        return flask.jsonify({'ok': False, 'error': 'expression vide'})
    if n < 2:
        n = 2
    allowed = dict((k, getattr(math, k)) for k in
                   ['exp','sqrt','log','log10','log2','sin','cos','tan','tanh','sinh','cosh',
                    'atan','asin','acos','pow','fabs','floor','ceil','pi','e','erf'])
    allowed['abs'] = abs
    step = (zmax - zmin) / (n - 1)
    zs, ys = [], []
    try:
        for i in range(n):
            z = zmin + i * step
            ns = dict(allowed); ns['z'] = z
            y = eval(expr, {'__builtins__': {}}, ns)     # namespace restreint
            zs.append(z); ys.append(float(y))
    except Exception as ex:
        return flask.jsonify({'ok': False, 'error': str(ex)})
    return flask.jsonify({'ok': True, 'z': zs, 'y': ys})

@app.route('/scene/<path:name>')
def load_named_scene(name):
    '''
    Load a named scene : copy it into static/pos.json (so a refresh keeps it)
    and return its JSON content to the client.
    '''
    path = os.path.join('static', 'scenes', name + '.json')
    if not os.path.exists(path):
        return flask.jsonify({'error': 'scene not found'}), 404
    with open(path, 'r') as f:
        content = f.read()
    with open('static/pos.json', 'w') as f:   # makes it the current scene
        f.write(content)
    return flask.Response(content, mimetype='application/json')

@app.route('/scene_delete/<path:name>', methods=['GET', 'POST'])
def delete_named_scene(name):
    '''
    Delete a named scene file from static/scenes/.
    '''
    path = os.path.join('static', 'scenes', name + '.json')
    if os.path.exists(path):
        os.remove(path)
        return flask.jsonify({'ok': True})
    return flask.jsonify({'error': 'scene not found'}), 404

@app.route('/scene_rename/<path:name>', methods=['GET', 'POST'])
def rename_named_scene(name):
    '''
    Rename a named scene file : static/scenes/<name>.json -> static/scenes/<new>.json.
    The target name is passed as query/form parameter 'new'. Refuse to overwrite an
    existing scene (409) so a rename never clobbers another scene silently.
    '''
    new = (flask.request.values.get('new') or '').strip()
    if not new:
        return flask.jsonify({'error': 'empty new name'}), 400
    src = os.path.join('static', 'scenes', name + '.json')
    dst = os.path.join('static', 'scenes', new + '.json')
    if not os.path.exists(src):
        return flask.jsonify({'error': 'scene not found'}), 404
    if os.path.abspath(dst) == os.path.abspath(src):
        return flask.jsonify({'ok': True, 'name': new})        # renommage vers le même nom : no-op
    if os.path.exists(dst):
        return flask.jsonify({'error': 'name already exists'}), 409
    os.rename(src, dst)
    return flask.jsonify({'ok': True, 'name': new})

# Experiments in and out as one .zip file: scenes, reports, textures (scene_archive.py).
# A scene file written there drops its cached folder.
scene_archive.setup(app, lambda path: _folder_cache.pop(path, None))
# A scene as a self-contained web page, physics and Parameters panel included (web_export.py).
web_export.setup(app)

#---------------------------------------------------------------- Comptes rendus
# Les rapports d'experience vivaient dans le localStorage du navigateur (~5 Mo pour
# TOUT le site) : avec des figures PNG en base64, une centaine d'experiences saturait
# le quota et les figures etaient perdues. Ils sont desormais sur disque, comme les
# scenes -> plus de limite, et ils suivent le projet (portables, sauvegardables).

REPORTS_DIR = os.path.join('static', 'reports')

def _report_path(name):
    '''
    Chemin du fichier de rapport, ou None si le nom est invalide.
    Le nom vient de l'URL : on refuse separateurs et '..' pour qu'il ne puisse pas
    designer un fichier hors de static/reports/.
    '''
    name = (name or '').strip()
    if not name or '/' in name or '\\' in name or name == '..':
        return None
    return os.path.join(REPORTS_DIR, name + '.json')

def _ensure_reports_dir():
    if not os.path.isdir(REPORTS_DIR):
        os.makedirs(REPORTS_DIR)

@app.route('/report/<path:name>', methods=['GET'])
def get_report(name):
    '''
    Rapport d'une experience. Absent = rapport vide (et non une erreur) : une scene
    sans compte rendu est un cas normal.
    '''
    path = _report_path(name)
    if not path or not os.path.exists(path):
        return flask.jsonify({'md': '', 'figs': {}, 'seq': 0, 'descr': ''})
    with open(path, 'r') as f:
        return flask.Response(f.read(), mimetype='application/json')

@app.route('/report/<path:name>', methods=['POST'])
def save_report(name):
    '''
    Ecrit le rapport (texte + figures PNG en data-URL + description extraite).
    '''
    path = _report_path(name)
    if not path:
        return flask.jsonify({'error': 'invalid name'}), 400
    data = request.get_json(force=True, silent=True)
    if data is None:
        return flask.jsonify({'error': 'invalid json'}), 400
    _ensure_reports_dir()
    with open(path, 'w') as f:
        json.dump(data, f, ensure_ascii=True)
    return flask.jsonify({'ok': True})

@app.route('/reports')
def list_reports():
    '''
    { nom_de_scene : description } pour toutes les experiences ayant un rapport.
    On ne renvoie QUE la description (champ 'descr', calcule cote client a partir de
    !descr) : le markdown complet contient les figures base64, inutile de le charger
    pour remplir des bulles d'aide.
    '''
    out = {}
    for path in glob.glob(os.path.join(REPORTS_DIR, '*.json')):
        name = opb(path)[:-5]
        if not name.strip():
            continue
        try:
            with open(path, 'r') as f:
                d = json.load(f)
            descr = (d.get('descr') or '').strip()
            if descr:
                out[name] = descr
        except (ValueError, IOError):
            continue                                   # fichier corrompu : on l'ignore
    return flask.jsonify(out)

@app.route('/report_delete/<path:name>', methods=['GET', 'POST'])
def delete_report(name):
    path = _report_path(name)
    if path and os.path.exists(path):
        os.remove(path)
    return flask.jsonify({'ok': True})                 # deja absent = succes (idempotent)

@app.route('/report_rename/<path:name>', methods=['GET', 'POST'])
def rename_report(name):
    '''
    Suit le renommage d'une scene. Ne jamais ecraser un rapport existant.
    '''
    new = (flask.request.values.get('new') or '').strip()
    src, dst = _report_path(name), _report_path(new)
    if not src or not dst:
        return flask.jsonify({'error': 'invalid name'}), 400
    if os.path.abspath(src) == os.path.abspath(dst) or not os.path.exists(src):
        return flask.jsonify({'ok': True})
    if os.path.exists(dst):
        return flask.jsonify({'error': 'report already exists'}), 409
    _ensure_reports_dir()
    os.rename(src, dst)
    return flask.jsonify({'ok': True})

@app.route('/report_copy/<path:name>', methods=['GET', 'POST'])
def copy_report(name):
    '''
    Copie le rapport <name> vers ?new=<dst> quand une scene est nommee ou clonee
    (Save as). N'ecrase jamais un rapport existant a destination.
    '''
    new = (flask.request.values.get('new') or '').strip()
    src, dst = _report_path(name), _report_path(new)
    if not src or not dst:
        return flask.jsonify({'error': 'invalid name'}), 400
    if os.path.abspath(src) == os.path.abspath(dst) or not os.path.exists(src) or os.path.exists(dst):
        return flask.jsonify({'ok': True, 'copied': False})
    _ensure_reports_dir()
    sh.copyfile(src, dst)
    return flask.jsonify({'ok': True, 'copied': True})

@app.route('/report_migrate', methods=['POST'])
def migrate_reports():
    '''
    Reprise unique des rapports encore stockes dans le navigateur.
    N'ecrit QUE les rapports absents du disque : une reprise ne doit jamais ecraser
    un rapport deja edite cote serveur. Renvoie la liste des noms effectivement ecrits,
    que le client peut alors retirer de son localStorage.
    '''
    data = request.get_json(force=True, silent=True) or {}
    written = []
    _ensure_reports_dir()
    for name, state in data.items():
        path = _report_path(name)
        if not path or os.path.exists(path):
            continue
        try:
            with open(path, 'w') as f:
                json.dump(state, f, ensure_ascii=True)
            written.append(name)
        except IOError:
            continue
    return flask.jsonify({'ok': True, 'written': written})

@app.route('/config', methods=['GET', 'POST'])
def config_settings():
    '''
    Server settings, for the config editor (Ctrl+Shift+C). GET gives them; POST
    checks and saves the keys sent, into config.json. This computer only.
    The new values apply at once, except the browser ones (next start); a value
    set by an environment variable is saved but stays overridden.
    '''
    global config_saved, CONFIG
    if request.remote_addr not in server_log.LOCAL_ADDRESSES:
        return flask.jsonify({'error': 'The settings can only be changed on this computer'}), 403
    if request.method == 'POST':
        try:
            changes = app_config.validate(request.get_json(force=True, silent=True) or {})
            app_config.save(dict(config_saved, **changes))
        except ValueError as e:
            return flask.jsonify({'error': str(e)}), 400
        except OSError as e:
            return flask.jsonify({'error': 'config.json not written: {}'.format(e)}), 500
        config_saved = dict(config_saved, **changes)
        CONFIG = app_config.effective(config_saved)
        print('Settings saved in config.json: {}'.format(changes))
    return flask.jsonify({'saved': config_saved, 'effective': CONFIG,
                          'defaults': app_config.DEFAULTS,
                          'overridden': app_config.overridden()})

@app.route('/shutdown', methods=['GET', 'POST'])
def shutdown():
    '''
    Stop the server (usage local). On laisse la réponse partir puis on quitte le process.
    '''
    def _kill():
        time.sleep(0.3)
        os._exit(0)
    Thread(target=_kill).start()
    return flask.jsonify({'stopping': True})

def background_thread():
    """Example of how to send server generated events to clients."""
    count = 0
    # while True:
    #     #count += 1
    #     #data_accel = str(accelero(ser))[2:-5]
    #     #socketio.emit('accel_data',{'count': count, 'accel': str(data_accel)}, namespace='/mupy')
    #     socketio.emit('server_pos',{'count': 2, 'accel': "33"}, namespace='/pos')

@app.route('/')
def index():
    global thread
    # if thread is None:
    #     thread = Thread(target=background_thread)
    #     thread.daemon = True
    #     thread.start()
    return render_template('create_3d.html') #
    #return render_template('test_dropzone.html') #
    #return render_template('first_page.html') #

def chrome_candidates():
    '''Chrome's names on Linux and macOS, then where Windows installs it.'''
    names = ['google-chrome', 'google-chrome-stable', 'chromium-browser', 'chromium', 'chrome']
    for root in ('PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'):
        if os.environ.get(root):
            names.append(os.path.join(os.environ[root], 'Google', 'Chrome', 'Application', 'chrome.exe'))
    return names

def open_browser(delay=1.5):
    '''Ouvre automatiquement le navigateur (Chrome de préférence) sur l'appli.'''
    sleep(delay)                                          # laisser le serveur démarrer
    url = 'http://localhost:5000'
    for b in () if CONFIG['browser'] == 'default' else chrome_candidates():
        path = sh.which(b) or (b if os.path.isfile(b) else None)
        if path:
            subprocess.Popen([path, url])
            return
    webbrowser.open(url)                                  # repli : navigateur par défaut

def already_running():
    '''
    The port taken is most often the editor itself, left running. Started from
    the shortcut there is no window to report it in: open the running one rather
    than fail in silence. Returns True if this server has nothing left to do.
    '''
    try:
        page = urlopen('http://127.0.0.1:5000/', timeout=2).read().decode('utf-8', 'replace')
    except (URLError, OSError):
        return False                                      # nobody there: go on
    if 'Scene creation' in page:
        print('threejs_editor is already running: opening it.')
        if CONFIG['open_browser']:
            open_browser(delay=0)
    else:
        print('Port 5000 is used by another program: threejs_editor cannot start.')
    return True

if __name__ == '__main__':
    # Two settings driven by the environment, so that the same run.py serves both
    # the local desktop use and the container. The defaults reproduce exactly the
    # previous behaviour: nothing changes when launching ./launch.sh.
    #   APP_HOST=0.0.0.0     in a container 127.0.0.1 is the loopback OF THE
    #                        container -> unreachable from the host even with -p.
    #   APP_OPEN_BROWSER=0   a container has neither a browser nor a display.
    host = os.environ.get('APP_HOST', '127.0.0.1')        # socketio.run() default
    if os.environ.get('WERKZEUG_RUN_MAIN') != 'true' and already_running():
        sys.exit(0)
    if CONFIG['open_browser']:
        if os.environ.get('WERKZEUG_RUN_MAIN') != 'true':  # open once only (not on each reload)
            Thread(target=open_browser, daemon=True).start()
    socketio.run(app, host=host, debug=True)
