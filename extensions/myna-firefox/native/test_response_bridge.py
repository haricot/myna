import json,os,pathlib,struct,subprocess,sys,tempfile,signal
w=pathlib.Path(__file__).parent;host=w/'myna-response-bridge.py';v=json.loads('{"type": "response_completed", "version": 1, "source": "chatgpt", "completion": "ui_idle_unverified", "conversation": "/c/test", "question_id": "q1", "response_id": "a1", "question": "Explique CUDA", "answer": "## CUDA\\n\\n\\n\\nTexte **important**.\\n\\n\\n\\n```rust\\nfn main() {\\n  println!(\\"ok\\");\\n}\\n```\\n\\n\\n- Un\\n- Deux\\n\\n\\n| A | B |\\n| --- | --- |\\n| 1 | 2 |", "format": "rendered_markdown", "event_id": "027fee65037d746eac35321942974d73bbb55c0c54255231e368fc6b85691b89"}');
def call(event,env):
 b=json.dumps(event,ensure_ascii=False).encode();r=subprocess.run([sys.executable,str(host)],input=struct.pack('=I',len(b))+b,capture_output=True,env=env,check=True);n=struct.unpack('=I',r.stdout[:4])[0];assert n==len(r.stdout)-4;return json.loads(r.stdout[4:])
with tempfile.TemporaryDirectory() as td:
 env={**os.environ,'XDG_RUNTIME_DIR':td};assert call(v,env)['code']=='ROUTER_UNAVAILABLE';p=subprocess.Popen([sys.executable,str(host),'--listen'],env=env,stdout=subprocess.PIPE,text=True);assert p.stdout.readline().strip()=='MYNA_RESPONSE_ROUTER_READY'
 try:
  assert call(v,env)=={'ok':True,'duplicate':False};assert p.stdout.readline().startswith('MYNA_RESPONSE_EVENT=PASS');assert call(v,env)=={'ok':True,'duplicate':True};assert p.stdout.readline().strip()=='MYNA_RESPONSE_EVENT=DUPLICATE';assert call({**v,'answer':'tampered'},env)['code']=='INVALID_EVENT';assert call({**v,'action':'execute'},env)['code']=='INVALID_EVENT';assert pathlib.Path(td,'myna-response-router.sock').stat().st_mode&0o777==0o600
 finally:p.send_signal(signal.SIGINT);p.wait(timeout=5)
 assert not pathlib.Path(td,'myna-response-router.sock').exists();print('NATIVE_BRIDGE_ASSERTIONS=8 PASS')
