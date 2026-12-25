"""Read Film Room's saved reviews locally. Send only a selected MP4 to the owner's Genesis tab."""
import hashlib, json, math, os, re, secrets, shutil, subprocess, tempfile, threading, webbrowser
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
ROOT=Path.home()/"Library/Application Support/Genesis Highlights/Reviews-v20"
FF=Path("/Applications/Shotcut.app/Contents/MacOS/ffmpeg")
if not FF.exists() and shutil.which("ffmpeg"):
    FF=Path(shutil.which("ffmpeg"))
def read(path):
    try:
        value=json.loads(path.read_text())
        return value if isinstance(value,dict) else {}
    except (OSError,ValueError):return {}
def signature(src):
    with src.open("rb") as file:
        first=file.read(1000000)
        file.seek(max(0,src.stat().st_size-1000000))
        return hashlib.sha256(first+file.read()).hexdigest()[:20]
def assess(p):
    facts=[]
    def add(n,text):facts.append((n,text))
    kind=str(p.get("kind","")).lower()
    if "pick-six" in kind or "defensive td" in kind or "fumble td" in kind:add(42,"defensive touchdown")
    elif "touchdown" in kind or kind.endswith(" td"):add(30,"touchdown")
    elif kind in ["turnover","fumble","interception","fourth-down stop"]:add(24,"takeaway or stop")
    elif kind=="sack":add(9,"sack")
    if str(p.get("down","")).strip().startswith("4"):add(21,"fourth down")
    length=max([0]+[v for v in (p.get("returnYards"),p.get("gain"),p.get("auditYards")) if type(v)==int and 0<v<=110])
    if length>=20:add(min(30,length//3),str(length)+" yards")
    quarter=str(p.get("quarter","")).upper()
    clock=re.fullmatch(r"(\d+):([0-5]\d)",str(p.get("clock","")))
    late="OT" in quarter or (quarter in ["4","Q4","4TH"] and clock and 60*int(clock[1])+int(clock[2])<=120)
    try:
        a,b=map(int,p["score"])
        close=0<=min(a,b) and abs(a-b)<=8
    except (ValueError,TypeError,KeyError):close=False
    if late:add(29 if close else 10,"late in a one-score game" if close else "closing minutes or OT")
    if p.get("featured") or p.get("pinned"):add(15,"editor pick")
    if p.get("check") or "?" in kind:add(-12,"verify detection")
    return sum(v for v,_ in facts),", ".join(t for _,t in facts) or "manual review"
def candidates(root=ROOT):
    matches=read(root/"League.json").get("matches",{})
    rows=[]
    for key,m in matches.items():
        if not re.fullmatch("[a-f0-9]{20}",key):continue
        movie=Path(m.get("path") or "")
        if not movie.is_file():continue
        folder=root/key/"Cuts"
        pointer=folder/"active.txt"
        active=pointer.read_text().strip() if pointer.is_file() else ""
        files=[root/(key+".json")]+sorted(folder.glob("*.json"))
        for path in files:
            g=read(path)
            teams=g.get("teams") or m.get("teams")
            if g.get("source",key)!=key or not teams or len(teams)!=2:continue
            for index,p in enumerate(g.get("plays",[])):
                if any(p.get(k) for k in ("hidden","dismissed")) or p.get("duplicateOf") is not None:continue
                try:
                    start,end=float(p["start"]),float(p["end"])
                    if not (math.isfinite(end) and 0<=start<end and 1<=end-start<=90):continue
                    side=p.get("side")
                    if side not in (0,1):continue
                    tag=p.get("playerTag") or {}
                    player=tag.get("name","") if tag.get("visible",True) and tag.get("side")==side and tag.get("school") in (None,teams[side]) else ""
                    rating,why=assess(p)
                    week=m.get("week",-1)
                    stamp=" ".join([("Q"+str(p["quarter"])) if p.get("quarter") else "",p.get("clock") or ""]).strip()
                    info=dict(team=teams[side],title=p.get("title") or p.get("kind") or "Highlight",player=player,match=" at ".join(teams)+" · "+stamp,note=why)
                    is_active=path.stem==active or (active in ("","original") and path==files[0])
                    cut=(g.get("versionName") or ("Original" if path==files[0] else path.stem[:6]))
                    label="S%s · W%s · %s · %s%s"%(m.get("season","?"),week if week>=0 else "?", " at ".join(teams),cut," ★" if is_active else "")
                    rows.append((dict(info=info,rating=rating,week=week,label=label,kept=bool(p.get("on")),length=round(end-start,1),active=is_active),movie,key,start,end))
                except (KeyError,ValueError,TypeError):continue
    return sorted(rows,key=lambda x:(x[0]["active"],x[0]["rating"]),reverse=True)
def render(row,folder):
    data,movie,key,start,end=row
    if not movie.is_file() or signature(movie)!=key:raise ValueError("Relink the original game in Film Room and refresh.")
    if not FF.is_file():raise ValueError("Install Shotcut in Applications first.")
    out=folder/"Genesis.mp4"
    info=data["info"]
    caption="GENESIS   /   "+info["team"]+"   •   "+(info["player"]+"   " if info["player"] else "")+info["title"]
    (folder/"title.txt").write_text(caption[:70])
    for attempt in range(3):
        rate=min(5600,int((63000 if attempt<2 else 48000)/(end-start)))
        vf="fps=30,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1"
        if attempt==0:
            vf+=",drawtext=textfile=title.txt:expansion=none:fontcolor=white:fontsize=24:box=1:boxcolor=0x0b1b2e@0.86:boxborderw=12:x=32:y=34:enable='lt(t,3)'"
        result=subprocess.run([str(FF),"-hide_banner","-loglevel","error","-nostdin","-y","-ss",str(start),"-i",str(movie.resolve()),"-t",str(end-start),"-map","0:v:0","-map","0:a:0?","-vf",vf,"-c:v","libx264","-pix_fmt","yuv420p","-preset","veryfast","-b:v",str(rate)+"k","-maxrate",str(rate)+"k","-bufsize",str(rate)+"k","-c:a","aac","-b:a","96k","-movflags","+faststart",str(out)],cwd=folder,stderr=subprocess.PIPE,timeout=180)
        if result.returncode==0 and 0<out.stat().st_size<=9500000:return out.read_bytes()
    raise ValueError("Check the recording and shorten the play in Film Room.")
def main():
    key=secrets.token_hex(24)
    rows={}
    mutex=threading.Lock()
    class Local(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def send_bytes(self,value,kind="application/json",code=200):
            self.send_response(code)
            for k,v in [("Cache-Control","no-store"),("Content-Type",kind),("Referrer-Policy","no-referrer"),("X-Frame-Options","DENY"),("Content-Security-Policy","default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; media-src blob:"),("Content-Length",str(len(value)))]:self.send_header(k,v)
            self.end_headers();self.wfile.write(value)
        def do_GET(self):
            if self.headers.get("Host")!="127.0.0.1:"+str(self.server.server_port) or not self.path.startswith("/"+key+"/"):return self.send_error(404)
            route=self.path[len(key)+2:]
            if route=="":return self.send_bytes(Path(__file__).with_name("Review.html").read_bytes(),"text/html; charset=utf-8")
            if route=="list":
                values=[]
                for r in candidates():
                    ident=secrets.token_hex(12);rows[ident]=r
                    values.append(dict(r[0],id=ident))
                return self.send_bytes(json.dumps(values).encode())
            if route in rows:
                try:
                    with mutex,tempfile.TemporaryDirectory() as d:
                        clip=render(rows[route],Path(d))
                    return self.send_bytes(clip,"video/mp4")
                except (ValueError,OSError,subprocess.SubprocessError) as e:
                    return self.send_bytes(str(e).encode(),"text/plain",400)
            self.send_error(404)
    with ThreadingHTTPServer(("127.0.0.1",0),Local) as server:
        url="http://127.0.0.1:%d/%s/"%(server.server_port,key)
        print("Genesis Film Room • Keep this window open. Press Control-C when finished.\n"+url)
        webbrowser.open(url)
        try:server.serve_forever()
        except KeyboardInterrupt:pass
if __name__=="__main__":main()
