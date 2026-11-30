import importlib.util, json, os, pathlib, signal, socket, struct, subprocess, sys, tempfile, unittest
from test_response_queue import event, compact, HOST
AUDIO=HOST.with_name('myna-audio-notifier.py')
spec=importlib.util.spec_from_file_location('audio',AUDIO);audio=importlib.util.module_from_spec(spec);spec.loader.exec_module(audio)
def job(k):return dict(version=1,type='delivery_title',event_id=k,title=audio.TITLE)
class AudioTests(unittest.TestCase):
 def test_fifo_duplicate_capacity(self):
  q=audio.AudioQueue(2); a,b,c=['%064x'%i for i in range(3)]
  self.assertEqual(q.offer(compact(job(a))),'ACCEPTED');self.assertEqual(q.offer(compact(job(a))),'DUPLICATE');self.assertEqual(q.offer(compact(job(b))),'ACCEPTED');self.assertEqual(q.offer(compact(job(c))),'FULL');self.assertEqual(q.jobs.get(),a);self.assertEqual(q.offer(compact(job(c))),'ACCEPTED');self.assertEqual(q.jobs.get(),b);self.assertEqual(q.jobs.get(),c)
 def test_invalid(self):
  q=audio.AudioQueue()
  for v in [b'bad',compact({**job('a'*64),'title':'secret'}),compact({**job('a'*64),'answer':'secret'}),compact(job('bad')),compact({**job('a'*64),'version':True})]:self.assertEqual(q.offer(v),'INVALID')
 def test_dry_run_daemon(self):
  with tempfile.TemporaryDirectory() as td:
   env={**os.environ,'XDG_RUNTIME_DIR':td};p=subprocess.Popen([sys.executable,str(AUDIO),'--dry-run'],env=env,stdout=subprocess.PIPE,text=True)
   try:
    self.assertEqual(p.stdout.readline().strip(),'MYNA_AUDIO_READY')
    with socket.socket(socket.AF_UNIX,socket.SOCK_DGRAM) as s:
     for k in ['a'*64,'b'*64]:s.sendto(compact(job(k)),str(pathlib.Path(td)/'myna-audio-notifier.sock'))
    lines=[p.stdout.readline().strip() for _ in range(6)]
    self.assertEqual([x for x in lines if x.startswith('MYNA_AUDIO_PLAY=PASS')],['MYNA_AUDIO_PLAY=PASS '+'a'*12,'MYNA_AUDIO_PLAY=PASS '+'b'*12]);self.assertEqual(lines.count('MYNA_AUDIO_DRY_RUN='+audio.TITLE),2)
   finally:p.send_signal(signal.SIGINT);p.wait(timeout=5);p.stdout.close()
   self.assertFalse(pathlib.Path(td,'myna-audio-notifier.sock').exists())
 def test_native_fresh_only_and_optional(self):
  with tempfile.TemporaryDirectory() as td:
   env={**os.environ,'XDG_RUNTIME_DIR':td};p=subprocess.Popen([sys.executable,str(HOST),'--listen'],env=env,stdout=subprocess.PIPE,text=True)
   try:
    self.assertEqual(p.stdout.readline().strip(),'MYNA_RESPONSE_ROUTER_READY')
    def call(v):
     b=compact(v);r=subprocess.run([sys.executable,str(HOST),td+'/myna.response_bridge.json','firefox-anchor@myna.local'],input=struct.pack('=I',len(b))+b,env=env,capture_output=True,check=True,timeout=5);return json.loads(r.stdout[4:])
    a,b,c=event(1),event(2,'b'),event(3,'c')
    self.assertTrue(call(a)['ok']) # no audio receiver; normal reception
    with socket.socket(socket.AF_UNIX,socket.SOCK_DGRAM) as s:
     path=pathlib.Path(td)/'myna-audio-notifier.sock';s.bind(str(path));path.chmod(0o600);s.settimeout(.15)
     self.assertTrue(call(a)['duplicate']);self.assertTrue(call({'op':'queue_list','version':1})['ok']);self.assertFalse(call({**b,'answer':'invalid'})['ok'])
     with self.assertRaises(socket.timeout):s.recv(4096)
     for v in [b,c]:
      self.assertEqual(call(v),{'ok':True,'duplicate':False});self.assertEqual(json.loads(s.recv(4096)),job(v['event_id']))
     self.assertEqual(call({'op':'queue_list','version':1})['count'],3)
   finally:p.send_signal(signal.SIGTERM);p.wait(timeout=5);p.stdout.close()
if __name__=='__main__':unittest.main(verbosity=2)
