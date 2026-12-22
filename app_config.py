'''
Server settings, edited from the page with the config editor (Ctrl+Shift+C).

They are kept in config.json, next to run.py (not versioned: each computer has
its own). A missing file or key falls back to DEFAULTS. An environment variable
wins over the file, so the container keeps its own settings:
    APP_IDLE_SHUTDOWN_SEC  -> idle_shutdown_sec
    APP_OPEN_BROWSER       -> open_browser ('0' = no)
'''

import json, os

PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'config.json')

DEFAULTS = {
    'idle_shutdown_sec': 120,   # stop this long after the last page left; 0 = never
    'open_browser': True,       # open a page when the server starts
    'browser': 'chrome',        # 'chrome' (the default browser if Chrome is not found) or 'default'
}
BROWSERS = ('chrome', 'default')
ENV = {'idle_shutdown_sec': 'APP_IDLE_SHUTDOWN_SEC', 'open_browser': 'APP_OPEN_BROWSER'}


def validate(values):
    '''The known keys of values, checked and converted. Raises ValueError.'''
    out = {}
    if 'idle_shutdown_sec' in values:
        try:
            sec = float(values['idle_shutdown_sec'])
        except (TypeError, ValueError):
            raise ValueError('idle_shutdown_sec must be a number of seconds')
        if not 0 <= sec <= 86400:
            raise ValueError('idle_shutdown_sec must be between 0 and 86400')
        out['idle_shutdown_sec'] = sec
    if 'open_browser' in values:
        if not isinstance(values['open_browser'], bool):
            raise ValueError('open_browser must be true or false')
        out['open_browser'] = values['open_browser']
    if 'browser' in values:
        if values['browser'] not in BROWSERS:
            raise ValueError('browser must be one of ' + ', '.join(BROWSERS))
        out['browser'] = values['browser']
    return out


def read_file():
    '''The settings saved in config.json, over the defaults. A bad file is ignored.'''
    values = dict(DEFAULTS)
    try:
        with open(PATH, encoding='utf-8') as f:
            values.update(validate(json.load(f)))
    except FileNotFoundError:
        pass
    except (OSError, ValueError, AttributeError) as e:     # AttributeError: not an object
        print('config.json ignored ({}): default settings'.format(e))
    return values


def overridden():
    '''Keys set by an environment variable, with that variable's name.'''
    return {key: name for key, name in ENV.items() if os.environ.get(name) is not None}


def effective(values):
    '''values with the environment variables applied: what the server uses.'''
    out = dict(values)
    if 'idle_shutdown_sec' in overridden():
        out['idle_shutdown_sec'] = float(os.environ['APP_IDLE_SHUTDOWN_SEC'])
    if 'open_browser' in overridden():
        out['open_browser'] = os.environ['APP_OPEN_BROWSER'] != '0'
    return out


def save(values):
    '''Write config.json (all the keys), through a temporary file.'''
    tmp = PATH + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(values, f, indent=2)
    os.replace(tmp, PATH)
