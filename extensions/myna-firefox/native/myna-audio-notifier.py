#!/usr/bin/python3
"""Local, best-effort notification audio; no access to response text or consumer ACKs."""
import argparse, collections, json, os, pathlib, queue, re, shutil, socket, stat, subprocess, tempfile, threading
TITLE = 'Myna — Nouvelle réponse disponible'
MODEL = 'hf://gradium/phonon-40m-fr'
LIMIT = 32

def audio_path():
    p = pathlib.Path(os.environ['XDG_RUNTIME_DIR']); s = p.lstat()
    if not p.is_absolute() or not stat.S_ISDIR(s.st_mode) or s.st_uid != os.getuid() or s.st_mode & 0o077:
        raise PermissionError('private runtime directory required')
    return p / 'myna-audio-notifier.sock'

class AudioQueue:
    def __init__(self, limit=LIMIT):
        self.jobs = queue.Queue(limit); self.seen = collections.OrderedDict()
    def offer(self, raw):
        try: v = json.loads(raw)
        except (ValueError, UnicodeError): return 'INVALID'
        if not isinstance(v, dict) or set(v) != {'version','type','event_id','title'} or type(v['version']) is not int or v['version'] != 1 or v['type'] != 'delivery_title' or v['title'] != TITLE or not isinstance(v['event_id'], str) or not re.fullmatch('[a-f0-9]{64}',v['event_id']): return 'INVALID'
        k = v['event_id']
        if k in self.seen: return 'DUPLICATE'
        try: self.jobs.put_nowait(k)
        except queue.Full: return 'FULL'
        self.seen[k] = None
        if len(self.seen) > 1024: self.seen.popitem(last=False)
        return 'ACCEPTED'

def serve(play):
    p = audio_path(); q = AudioQueue(); stop = threading.Event()
    # Never unlink a pre-existing endpoint: avoid replacing a live daemon.
    old_umask = os.umask(0o077)
    try:
        with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as s:
            s.bind(str(p)); inode = p.lstat().st_ino
            try:
                p.chmod(0o600); s.settimeout(.25)
                def receive():
                    while not stop.is_set():
                        try: raw = s.recv(4096)
                        except socket.timeout: continue
                        except OSError: break
                        result = q.offer(raw)
                        print('MYNA_AUDIO_ENQUEUE='+result, flush=True)
                t = threading.Thread(target=receive,daemon=True); t.start()
                print('MYNA_AUDIO_READY',flush=True)
                try:
                    while True:
                        try: k = q.jobs.get(timeout=.25)
                        except queue.Empty: continue
                        try: play(); print('MYNA_AUDIO_PLAY=PASS '+k[:12],flush=True)
                        except Exception as e: print('MYNA_AUDIO_PLAY=FAIL '+type(e).__name__,flush=True)
                        finally: q.jobs.task_done()
                finally: stop.set(); t.join(timeout=1)
            finally:
                if p.exists() and p.lstat().st_ino == inode: p.unlink()
    finally: os.umask(old_umask)

def prepare(wav, model):
    import ptts
    tts = ptts.TTS(model, lang='fr')
    tts.save(str(wav), TITLE)
    if not wav.is_file() or wav.stat().st_size <= 44: raise RuntimeError('invalid generated WAV')

def main():
    a = argparse.ArgumentParser(description=__doc__); a.add_argument('--model',default=MODEL); a.add_argument('--dry-run',action='store_true'); a.add_argument('--test',action='store_true'); args = a.parse_args()
    with tempfile.TemporaryDirectory(prefix='myna-audio-', dir=audio_path().parent) as td:
        wav=pathlib.Path(td)/'title.wav'
        if args.dry_run:
            def play(): print('MYNA_AUDIO_DRY_RUN='+TITLE,flush=True)
        else:
            player=shutil.which('pw-play')
            if not player: raise RuntimeError('pw-play absent (PipeWire)')
            print('MYNA_AUDIO_MODEL_LOADING',flush=True); prepare(wav,args.model)
            def play(): subprocess.run([player,str(wav)],check=True,timeout=20)
        if args.test: play(); print('MYNA_AUDIO_TEST=PASS',flush=True)
        else: serve(play)

if __name__ == '__main__':
    try: main()
    except KeyboardInterrupt: pass
    except Exception as e: raise SystemExit('MYNA_AUDIO_FAILED: '+str(e))
