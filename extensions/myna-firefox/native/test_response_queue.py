import concurrent.futures,hashlib,json,os,pathlib,runpy,signal,subprocess,sys,tempfile,unittest
HOST=pathlib.Path(__file__).with_name('myna-response-bridge.py');m=runpy.run_path(str(HOST));Q=m['ResponseQueue'];compact=m['compact']
def event(i,conv='a',answer='Réponse'):
 v=dict(type='response_completed',version=1,source='chatgpt',completion='ui_idle_unverified',conversation='/c/'+conv,question_id='q'+str(i),response_id='a'+str(i),question='Question',answer=answer,format='rendered_markdown');v['event_id']=hashlib.sha256(compact(v)).hexdigest();return v
def op(name,**kw):return dict(op=name,version=1,**kw)
class Tests(unittest.TestCase):
 def setUp(self):self.q=Q(limit=2);self.a=event(1);self.b=event(2,'b');self.c=event(3)
 def test_fifo(self):
  self.q.handle(self.a);self.q.handle(self.b);self.assertEqual(self.q.handle(op('queue_next',consumer='summary'))['event'],self.a)
  self.assertEqual(self.q.handle(op('queue_ack',consumer='summary',event_id=self.b['event_id']))['code'],'QUEUE_ACK_OUT_OF_ORDER')
 def test_independent(self):
  self.q.handle(self.a);self.q.handle(self.b);self.q.handle(op('queue_ack',consumer='summary',event_id=self.a['event_id']));self.assertEqual(self.q.handle(op('queue_next',consumer='summary'))['event'],self.b);self.assertEqual(self.q.handle(op('queue_next',consumer='decision'))['event'],self.a)
  self.q.handle(op('queue_ack',consumer='decision',event_id=self.a['event_id']));self.assertEqual(self.q.handle(op('queue_list'))['count'],1);self.assertTrue(self.q.handle(self.a)['duplicate'])
 def test_capacity(self):
  self.q.handle(self.a);self.q.handle(self.b);self.assertEqual(self.q.handle(self.c)['code'],'QUEUE_FULL');self.assertTrue(self.q.handle(self.a)['duplicate']);self.assertEqual(self.q.handle(op('queue_list'))['count'],2)
 def test_bytes(self):self.assertEqual(Q(byte_limit=1).handle(self.a)['code'],'QUEUE_FULL')
 def test_meta(self):
  self.q.handle(self.a);r=self.q.handle(op('queue_list'));self.assertEqual(r['items'][0]['conversation'],'/c/a');self.assertNotIn('question',r['items'][0]);self.assertNotIn('answer',r['items'][0]);self.assertEqual(r['items'][0]['pending'],['summary','decision'])
 def test_invalid(self):
  for v in [{**self.a,'answer':'tamper'},op('queue_ack',consumer='bad',event_id=self.a['event_id']),{'op':'queue_list','version':True},op('queue_list',extra=True)]:self.assertFalse(self.q.handle(v)['ok'])
 def test_concurrent(self):
  q=Q();vs=[event(i,str(i)) for i in range(24)]
  with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:rs=list(pool.map(q.handle,vs+vs))
  self.assertEqual(sum(r['ok'] and not r['duplicate'] for r in rs),24);self.assertEqual(q.handle(op('queue_list'))['count'],24)
 def test_socket(self):
  with tempfile.TemporaryDirectory() as td:
   env={**os.environ,'XDG_RUNTIME_DIR':td};p=subprocess.Popen([sys.executable,str(HOST),'--listen'],env=env,stdout=subprocess.PIPE,text=True)
   try:
    self.assertEqual(p.stdout.readline().strip(),'MYNA_RESPONSE_ROUTER_READY')
    def call(v,firefox=True):
     import struct
     argv=[str(pathlib.Path(td)/'myna.response_bridge.json'),'firefox-anchor@myna.local'] if firefox else []
     b=compact(v);r=subprocess.run([sys.executable,str(HOST),*argv],input=struct.pack('=I',len(b))+b,capture_output=True,env=env,check=True,timeout=5)
     self.assertGreaterEqual(len(r.stdout),4);self.assertEqual(struct.unpack('=I',r.stdout[:4])[0],len(r.stdout)-4);self.assertEqual(r.stderr,b'');return json.loads(r.stdout[4:])
    vs=[event(i,str(i)) for i in range(6)]
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:rs=list(pool.map(call,vs))
    self.assertTrue(all(r['ok'] for r in rs));self.assertEqual(call(op('queue_list'))['count'],6);self.assertEqual(call(op('queue_list'),False)['count'],6);self.assertTrue(call(vs[0])['duplicate']);self.assertFalse(call(op('queue_next',consumer='summary'))['ok'])
    def cli(*args):return json.loads(subprocess.check_output([sys.executable,str(HOST),*args],env=env))
    first=cli('--queue-next','summary')['event'];self.assertTrue(cli('--queue-ack','summary',first['event_id'])['ok']);self.assertEqual(cli('--queue-next','decision')['event'],first);self.assertTrue(cli('--queue-ack','decision',first['event_id'])['ok']);self.assertEqual(cli('--queue-list')['count'],5)
   finally:p.send_signal(signal.SIGTERM);p.wait(timeout=6);p.stdout.close()
   self.assertFalse(pathlib.Path(td,'myna-response-router.sock').exists())
 def test_wrong_native_argv(self):
  for argv in [('/tmp/myna.response_bridge.json','other@example.org'),('myna.response_bridge.json','firefox-anchor@myna.local'),('/tmp/other.json','firefox-anchor@myna.local')]:
   r=subprocess.run([sys.executable,str(HOST),*argv],input=b'',capture_output=True,timeout=5)
   self.assertNotEqual(r.returncode,0);self.assertEqual(r.stdout,b'')
if __name__=='__main__':unittest.main(verbosity=2)
