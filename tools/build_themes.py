# 主题表 -> index.html / fx.js / i18n.js。底色就是主题色：面板只比底色略浅或略深，三大营养素的颜色按每个底色单独算。
# 用法：在仓库根目录运行 python3 tools/build_themes.py（需要 numpy）。改主题就改 tools/themes.json 里的 bg / bInk / bInk2 / pattern，其余颜色都由这里算出来。
import json,re,itertools,numpy as np
T=json.load(open('tools/themes.json',encoding='utf-8'))
h2r=lambda c:np.array([int(c[i:i+2],16)/255 for i in (1,3,5)])
r2h=lambda v:'#'+''.join(f'{int(round(max(0,min(1,q))*255)):02x}' for q in v)
lin=lambda v:np.where(v<=.04045,v/12.92,((v+.055)/1.055)**2.4)
unl=lambda v:np.where(v<=.0031308,v*12.92,1.055*np.clip(v,0,None)**(1/2.4)-.055)
lumv=lambda L:L@np.array([.2126,.7152,.0722])
lum=lambda c:float(lumv(lin(h2r(c))))
cr=lambda a,b:(max(lum(a),lum(b))+.05)/(min(lum(a),lum(b))+.05)
mix=lambda a,b,t:r2h(h2r(a)*(1-t)+h2r(b)*t)
M1=np.array([[.4122214708,.5363325363,.0514459929],[.2119034982,.6806995451,.1073969566],[.0883024619,.2817188376,.6299787005]])
M2=np.array([[.2104542553,.7936177850,-.0040720468],[1.9779984951,-2.4285922050,.4505937099],[.0259040371,.7827717662,-.8086757660]])
def lab(L): return np.cbrt(L@M1.T)@M2.T          # 线性 RGB -> OKLab
def lch2lin(l,c,h):
    a,b=c*np.cos(np.radians(h)),c*np.sin(np.radians(h)); return (np.linalg.inv(M2)@np.array([l,a,b]))**3@np.linalg.inv(M1).T
CVD={'deut':np.array([[.367322,.860646,-.227968],[.280085,.672501,.047413],[-.011820,.042940,.968881]]),'prot':np.array([[.152286,1.052583,-.204868],[.114503,.786281,.099216],[-.003882,-.048116,1.051998]])}
HUE={'f':[40,47,55,65,78],'c':[240,250,260],'p':[12,18,25]}   # 橙 / 蓝 / 绯红，贴近星空那条色带
REF={'f':['#e0602a','#e17a2e'],'c':['#2f66a8','#5f93cf'],'p':['#b81f3c','#cf3b5c']}   # 之前定下的两组数据色，能用就尽量贴着它
def cands(role,paper,field,bg,minc=3.0):
    out={}
    refs=[lab(lin(h2r(x))) for x in REF[role]]
    for h in HUE[role]:
        for l in np.arange(.2,.975,.025):
            cmax=0
            for c in np.arange(.02,.34,.01):
                v=lch2lin(l,c,h)
                if v.min()<-1e-4 or v.max()>1+1e-4: break
                cmax=c
            for c in {round(cmax*q,2) for q in (1,.85,.7,.55)}:
                if c<.06: continue
                if role=='f' and ((l<.68 and h>47) or (h>=65 and c<cmax*.84)): continue   # 暗的黄橙就是土黄，不要
                v=np.clip(lch2lin(l,c,h),0,1); hx=r2h(unl(v))
                if cr(hx,paper)>=minc and cr(hx,field)>=minc-.25 and cr(hx,bg)>=minc-.2: out[hx]=min(float(np.linalg.norm(lab(lin(h2r(hx)))-r))*100 for r in refs)
    return sorted(out.items(),key=lambda kv:kv[1])[:110]
def pick(paper,field,light_ink,bg):
    C={r:cands(r,paper,field,bg) for r in 'fcp'}
    if not all(C.values()): return None
    P={r:{k:np.array([lab((lin(h2r(x))@m.T).clip(0,1)) for x,_ in C[r]]) for k,m in {'n':np.eye(3),**CVD}.items()} for r in 'fcp'}
    far={r:np.array([c for _,c in C[r]]) for r in 'fcp'}
    def d(a,b):
        dn=np.linalg.norm(P[a]['n'][:,None]-P[b]['n'][None],axis=2)*100
        dc=np.minimum(*[np.linalg.norm(P[a][k][:,None]-P[b][k][None],axis=2)*100 for k in CVD])
        return np.minimum(dn/15,dc/8)
    fc,fp,cp=d('f','c'),d('f','p'),d('c','p')
    raw=np.minimum(np.minimum(fc[:,:,None],fp[:,None,:]),cp[None,:,:])
    dist=far['f'][:,None,None]+far['c'][None,:,None]+far['p'][None,None,:]
    lp=lum(paper); side={r:np.array([(lum(x)>lp)==light_ink for x,_ in C[r]]) for r in 'fcp'}   # 和字同一边：浅字配浅色条，深字配深色条
    same=side['f'][:,None,None]&side['c'][None,:,None]&side['p'][None,None,:]
    for ok in (same&(raw>=1.15),same&(raw>=1.0),same&(raw>=.85),same&(raw>=.7),raw>=1.15,raw>=0):
        if ok.any(): s=np.where(ok,-dist,-1e9); break
    i,j,k=np.unravel_index(s.argmax(),s.shape); return C['f'][i][0],C['c'][j][0],C['p'][k][0],float(raw[i,j,k])
def bad(paper,bg,ink):
    best=None
    for h in (25,30,20):
        for l in np.arange(.2,.975,.025):
            for c in np.arange(.3,.07,-.01):
                v=lch2lin(l,c,h)
                if v.min()<-1e-4 or v.max()>1+1e-4: continue
                hx=r2h(unl(np.clip(v,0,1)))
                if cr(hx,paper)>=4.5 and cr(hx,bg)>=4.5 and (not best or c>best[1]): best=(hx,c)
                break
    return best[0] if best else ink
rows=[]; warn=[]
for t in T:
    bg,ink=t['bg'].lower(),t['bInk'].lower(); dark_ink=lum(ink)<lum(bg)
    paper=mix(bg,'#ffffff',.14) if dark_ink else (mix(bg,ink,.07) if lum(bg)<.03 else mix(bg,'#000000',.12))
    ink2=t['bInk2'].lower(); k=0
    while (cr(ink2,bg)<4.5 or cr(ink2,paper)<4.5) and k<40: ink2=mix(ink2,ink,.08); k+=1
    v=dict(id=t['id'],mode='light' if lum(bg)>.18 and dark_ink else ('dark' if lum(bg)<.18 else 'light'),bg=bg,ink=ink,ink2=ink2,paper=paper,
           bLine=mix(bg,ink,.24),bField=mix(bg,ink,.08),pLine=mix(paper,ink,.24),pField=mix(paper,ink,.09))
    r=pick(paper,v['pField'],not dark_ink,bg)
    if not r: raise SystemExit('没有可用的数据色：'+t['id'])
    v['f'],v['c'],v['p'],v['sep']=r; v['bad']=bad(paper,bg,ink)
    assert cr(ink,bg)>=4.5 and cr(ink,paper)>=4.5,(t['id'],cr(ink,bg),cr(ink,paper))
    if v["sep"]<1.0: warn.append((t['id'],round(v['sep'],2)))
    rows.append(v); print(f"{t['id']:10} 底{bg} 面板{paper} 字{ink} {cr(ink,paper):4.1f} 次字{cr(ink2,paper):4.1f} | 脂{v['f']} 碳{v['c']} 蛋{v['p']} 区分度{v['sep']:.2f} 对比{min(cr(v[x],paper) for x in 'fcp'):.1f} | 警示{v['bad']}")
print('区分度不到 1 的（色觉障碍者要靠文字标签分辨）：',warn or '无')
blk=lambda v: f"color-scheme:{v['mode']};--bg:{v['bg']};--b-ink:{v['ink']};--b-ink2:{v['ink2']};--b-line:{v['bLine']};--b-field:{v['bField']};--paper:{v['paper']};--p-ink:{v['ink']};--p-ink2:{v['ink2']};--p-line:{v['pLine']};--p-field:{v['pField']};--f:{v['f']};--c:{v['c']};--p:{v['p']};--bad:{v['bad']};--ok:{v['c']}"
by={v['id']:v for v in rows}; autoL,autoD=by['manual'],by['console']
h=open('index.html',encoding='utf-8').read()
a=h.index(":root{color-scheme:"); b=h.index("/* 页面底色上的东西")
h=h[:a]+f":root{{{blk(autoL)}}}\n"+"".join(f"[data-theme={v['id']}]{{{blk(v)}}}\n" for v in rows)+h[b:]
h,n=re.subn(r"@media \(prefers-color-scheme: dark\)\{:root:not\(\[data-theme\]\)\{[^}]*\}\}", f"@media (prefers-color-scheme: dark){{:root:not([data-theme]){{{blk(autoD)}}}}}", h); assert n==1
h=re.sub(r'(<meta name="theme-color" content=")#[0-9a-f]{6}(" media="\(prefers-color-scheme: light\)">)',rf"\g<1>{autoL['bg']}\2",h)
h=re.sub(r'(<meta name="theme-color" content=")#[0-9a-f]{6}(" media="\(prefers-color-scheme: dark\)">)',rf"\g<1>{autoD['bg']}\2",h)
h=h.replace("/* 页面底色上的东西用 b- 这组颜色，面板里的东西用 p- 这组；这样亮色主题可以整页上色，数据仍然画在浅色面板上 */","/* 页面底色上的东西用 b- 这组颜色，面板里的东西用 p- 这组。底色就是主题色，面板只比底色略浅或略深；数据色按每个底色单独算（test 里的 build_themes.py） */")
open('index.html','w',encoding='utf-8').write(h)
x=open('fx.js',encoding='utf-8').read()
x,n1=re.subn(r"const THEMES = \[[^\n]*\];","const THEMES = [['auto', '跟随系统'], "+", ".join(f"['{t['id']}', '{t['zh']}']" for t in T)+"];",x,count=1)
x,n2=re.subn(r"const PAT = \{[^}]*\}, AUTO_L = '[^']*', AUTO_D = '[^']*';","const PAT = { "+", ".join(f"'{t['id']}': '{t['pattern']}'" for t in T)+" }, AUTO_L = 'manual', AUTO_D = 'console';",x,count=1)
x,n3=re.subn(r"const SW = \{[^}]*\};","const SW = { "+", ".join(f"'{v['id']}': ['{v['bg']}', '{v['ink']}']" for v in rows)+" };",x,count=1); assert n1==n2==n3==1
open('fx.js','w',encoding='utf-8').write(x)
i=open('i18n.js',encoding='utf-8').read()
m=re.search(r"\n    /\*THEMES\*/[^\n]*",i)
line="\n    /*THEMES*/ "+" ".join(f"'{t['zh']}': {json.dumps(t['en'])}," for t in T)
if m: i=i[:m.start()]+line+i[m.end():]
else: assert "    '语言': 'Language'," in i; i=i.replace("    '语言': 'Language',",line.lstrip('\n')+"\n    '语言': 'Language',",1)
open('i18n.js','w',encoding='utf-8').write(i)
json.dump({'rows':rows,'names':[t['zh'] for t in T],'en':[t['en'] for t in T],'pat':[t['pattern'] for t in T]},open('/tmp/theme_ids.json','w'),ensure_ascii=False)
