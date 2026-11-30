#!/usr/bin/python3
"""Read-only response event native host and local in-memory qualification receiver."""
import argparse,collections,hashlib,json,os,pathlib,re,socket,stat,struct,sys,threading,concurrent.futures,signal
MAX=240000
MAX_FRAME=MAX+65536
CONSUMERS=("summary","decision")
QUEUE_LIMIT=64
BYTE_LIMIT=8*1024*1024
KEYS=['type','version','source','completion','conversation','question_id','response_id','question','answer','format']
ID=re.compile(r'[A-Za-z0-9_-]{1,160}\Z')
def compact(v):return json.dumps(v,ensure_ascii=False,separators=(',',':')).encode('utf-8')
def validate(v):
    if not isinstance(v,dict) or set(v)!=set(KEYS+['event_id']):return False
    if v['type']!='response_completed' or type(v['version']) is not int or v['version']!=1 or v['source']!='chatgpt' or v['completion']!='ui_idle_unverified' or v['format']!='rendered_markdown':return False
    if any(not isinstance(v[k],str) for k in KEYS if k!='version') or not isinstance(v['event_id'],str):return False
    if not re.fullmatch(r'/(?:c/[A-Za-z0-9_-]+|g/[A-Za-z0-9_-]+/c/[A-Za-z0-9_-]+)',v['conversation']):return False
    if not all(ID.fullmatch(v[k]) for k in ('question_id','response_id')) or v['question_id']==v['response_id'] or not v['question'].strip() or not v['answer'].strip():return False
    return len(compact(v))<=MAX and hashlib.sha256(compact({k:v[k] for k in KEYS})).hexdigest()==v['event_id']
def read_exact(f,n):
    b=f.read(n)
    if len(b)!=n:raise ValueError('short frame')
    return b
def read(f):
    n=struct.unpack('=I',read_exact(f,4))[0]
    if not 0<n<=MAX_FRAME:raise ValueError('bad length')
    return json.loads(read_exact(f,n))
def write(f,v):
    b=compact(v)
    if not 0<len(b)<=MAX_FRAME:raise ValueError('bad length')
    f.write(struct.pack('=I',len(b))+b);f.flush()
def private_path():
    d=pathlib.Path(os.environ['XDG_RUNTIME_DIR']);s=d.lstat()
    if not d.is_absolute() or not stat.S_ISDIR(s.st_mode) or s.st_uid!=os.getuid() or s.st_mode&0o077:raise PermissionError('private runtime directory required')
    return d/'myna-response-router.sock'
def same_peer(s):return struct.unpack('3i',s.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))[1]==os.getuid()
def err(code):return {'ok':False,'code':code}
def rpc(v):
    try:
        p=private_path();m=p.lstat()
        if not stat.S_ISSOCK(m.st_mode) or m.st_uid!=os.getuid() or m.st_mode&0o077:return err('UNSAFE_ROUTER_SOCKET')
        with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as s:
            s.settimeout(3);s.connect(str(p))
            if not same_peer(s):return err('UNSAFE_ROUTER_PEER')
            with s.makefile('rwb') as f:
                write(f,v);r=read(f)
                return r if isinstance(r,dict) and type(r.get('ok')) is bool else err('ROUTER_REJECTED')
    except (OSError,ValueError,KeyError,UnicodeError):return err('ROUTER_UNAVAILABLE')
def forward(v):
    if isinstance(v,dict) and type(v.get('version')) is int and v=={'op':'queue_list','version':1}:return rpc(v)
    if not validate(v):return err('INVALID_EVENT')
    r=rpc(v)
    return {'ok':True,'duplicate':r.get('duplicate') is True} if r.get('ok') is True else err(r.get('code','ROUTER_REJECTED'))
def native():
    v=None
    try:v=read(sys.stdin.buffer);r=forward(v)
    except (ValueError,TypeError,UnicodeError,KeyError):r=err('INVALID_EVENT')
    # Optional audio sidecar: only a newly admitted event, never queue reads or duplicates.
    if isinstance(v,dict) and v.get('type')=='response_completed' and r.get('ok') is True and r.get('duplicate') is False:
        offer_audio(v['event_id'])
    write(sys.stdout.buffer,r)

def offer_audio(event_id):
    try:
        p=private_path().with_name('myna-audio-notifier.sock');m=p.lstat()
        if not stat.S_ISSOCK(m.st_mode) or m.st_uid!=os.getuid() or m.st_mode&0o077:return
        with socket.socket(socket.AF_UNIX,socket.SOCK_DGRAM) as s:
            s.setblocking(False)
            s.sendto(compact({'version':1,'type':'delivery_title','event_id':event_id,'title':'Myna — Nouvelle réponse disponible'}),str(p))
    except FileNotFoundError:pass # audio disabled
    except (OSError,ValueError,KeyError):print('MYNA_AUDIO_ENQUEUE=UNAVAILABLE',file=sys.stderr)
class ResponseQueue:
    def __init__(self,limit=QUEUE_LIMIT,byte_limit=BYTE_LIMIT):
        self.limit=limit;self.byte_limit=byte_limit;self.items=collections.OrderedDict();self.seen=collections.OrderedDict();self.bytes=0;self.seq=0;self.lock=threading.Lock()
    def meta(self,k,item):
        v,done,n,seq=item
        return {'event_id':k,'conversation':v['conversation'],'question_chars':len(v['question']),'answer_chars':len(v['answer']),'sequence':seq,'pending':[c for c in CONSUMERS if c not in done]}
    def handle(self,v):
        with self.lock:
            if validate(v):
                k=v['event_id']
                if k in self.items or k in self.seen:return {'ok':True,'duplicate':True}
                n=len(compact(v))
                if len(self.items)>=self.limit or self.bytes+n>self.byte_limit:return err('QUEUE_FULL')
                self.seq+=1;self.items[k]=(v,set(),n,self.seq);self.bytes+=n
                return {'ok':True,'duplicate':False}
            if not isinstance(v,dict) or type(v.get('version')) is not int or v['version']!=1:return err('INVALID_EVENT')
            if v=={'op':'queue_list','version':1}:
                return {'ok':True,'count':len(self.items),'limit':self.limit,'bytes':self.bytes,'byte_limit':self.byte_limit,'items':[self.meta(k,x) for k,x in self.items.items()]}
            c=v.get('consumer');op=v.get('op')
            if c not in CONSUMERS:return err('INVALID_EVENT')
            next_item=next(((k,x) for k,x in self.items.items() if c not in x[1]),None)
            if op=='queue_next' and set(v)=={'op','version','consumer'}:
                return {'ok':True,'event':next_item[1][0] if next_item else None}
            if op=='queue_ack' and set(v)=={'op','version','consumer','event_id'}:
                k=v['event_id']
                if not isinstance(k,str) or not re.fullmatch('[0-9a-f]{64}',k):return err('INVALID_EVENT')
                if k in self.seen or (k in self.items and c in self.items[k][1]):return {'ok':True,'duplicate':True}
                if not next_item or next_item[0]!=k:return err('QUEUE_ACK_OUT_OF_ORDER')
                _,done,n,_=next_item[1];done.add(c)
                if len(done)==len(CONSUMERS):
                    del self.items[k];self.bytes-=n;self.seen[k]=None
                    if len(self.seen)>1024:self.seen.popitem(last=False)
                return {'ok':True,'duplicate':False}
            return err('INVALID_EVENT')
def listen(show_text=False):
    p=private_path();q=ResponseQueue();os.umask(0o077);slots=threading.BoundedSemaphore(8);log_lock=threading.Lock()
    def client(conn):
        try:
            with conn:
                conn.settimeout(3)
                if not same_peer(conn):return
                with conn.makefile('rwb') as f:
                    try:v=read(f);r=q.handle(v)
                    except (ValueError,TypeError,UnicodeError,KeyError):v=None;r=err('INVALID_EVENT')
                    write(f,r)
                    if isinstance(v,dict) and v.get('type')=='response_completed' and r.get('ok'):
                        with log_lock:
                            if r.get('duplicate'):print('MYNA_RESPONSE_EVENT=DUPLICATE',flush=True)
                            else:
                                print('MYNA_RESPONSE_EVENT=PASS '+json.dumps({'event_id':v['event_id'],'question_chars':len(v['question']),'answer_chars':len(v['answer']),'completion':v['completion']}),flush=True)
                                if show_text:print(json.dumps({'question':v['question'],'answer':v['answer']},ensure_ascii=False),flush=True)
        except (OSError,ValueError,TypeError,UnicodeError):pass
        finally:slots.release()
    with socket.socket(socket.AF_UNIX,socket.SOCK_STREAM) as server:
        server.bind(str(p));inode=p.lstat().st_ino
        try:
            p.chmod(0o600);server.listen(32);print('MYNA_RESPONSE_ROUTER_READY',flush=True)
            with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
                while True:
                    conn,_=server.accept()
                    if not slots.acquire(blocking=False):conn.close();continue
                    pool.submit(client,conn)
        finally:
            if p.exists() and p.lstat().st_ino==inode:p.unlink()
if __name__=='__main__':
    # Firefox sendNativeMessage passes manifest path and extension ID.
    args_native=sys.argv[1:]
    firefox_native=(len(args_native)==2 and os.path.isabs(args_native[0])
                    and pathlib.Path(args_native[0]).name=='myna.response_bridge.json'
                    and args_native[1]=='firefox-anchor@myna.local')
    if not args_native or firefox_native:native()
    else:
        a=argparse.ArgumentParser();g=a.add_mutually_exclusive_group(required=True);g.add_argument('--listen',action='store_true');g.add_argument('--queue-list',action='store_true');g.add_argument('--queue-next',choices=CONSUMERS);g.add_argument('--queue-ack',nargs=2,metavar=('CONSUMER','EVENT_ID'));a.add_argument('--show-text',action='store_true');args=a.parse_args()
        if args.show_text and not args.listen:a.error('--show-text requires --listen')
        if args.listen:
            def stop(signum,frame):raise KeyboardInterrupt
            signal.signal(signal.SIGTERM,stop)
            try:listen(args.show_text)
            except KeyboardInterrupt:pass
            except (OSError,KeyError) as e:print('MYNA_RESPONSE_ROUTER_FAILED:',e,file=sys.stderr);sys.exit(1)
        else:
            v={'op':'queue_list','version':1} if args.queue_list else {'op':'queue_next','version':1,'consumer':args.queue_next} if args.queue_next else {'op':'queue_ack','version':1,'consumer':args.queue_ack[0],'event_id':args.queue_ack[1]}
            r=rpc(v);print(json.dumps(r,ensure_ascii=False,indent=2));sys.exit(0 if r.get('ok') else 1)
