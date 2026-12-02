/** BinTV generates its match artwork from the flags in its event feed. */
const cache = new Map<string, Promise<string | null>>();
const images = new Map<string, Promise<HTMLImageElement | null>>();
const pending = new Map<Element, () => void>();
let observer: IntersectionObserver | null = null;
/** Disconnect old lazy cards before a directory redraw, so detached cards do not accumulate. */
export function clearPendingBintvPosters(): void { observer?.disconnect(); pending.clear(); }
export function queueBintvPoster(element: Element, start: () => void): void {
  if (!('IntersectionObserver' in window)) { start(); return; }
  observer ||= new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      observer?.unobserve(entry.target); const task = pending.get(entry.target); pending.delete(entry.target); task?.();
    }
  }, {rootMargin:'400px'});
  pending.set(element, start); observer.observe(element);
}
function remember<K, V>(map: Map<K, V>, key: K, value: V, limit: number): void {
  if (map.has(key)) map.delete(key);
  map.set(key, value);
  while (map.size > limit) map.delete(map.keys().next().value!);
}
function loadImage(url: string): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null);
  if (images.has(url)) return images.get(url)!;
  const load = (src: string) => new Promise<HTMLImageElement | null>(resolve => {
    const img = new Image(); img.crossOrigin = 'anonymous'; img.referrerPolicy = 'no-referrer';
    const timer = setTimeout(() => resolve(null), 8000);
    img.onload = () => { clearTimeout(timer); resolve(img); }; img.onerror = () => { clearTimeout(timer); resolve(null); }; img.src = src;
  });
  // BinTV itself uses wsrv.nl when a badge host does not allow canvas CORS.
  const promise = load(url).then(img => img || load(`https://wsrv.nl/?w=800&output=png&url=${encodeURIComponent(url)}`));
  remember(images, url, promise, 48); return promise;
}
function tone(img: HTMLImageElement | null, fallback: number[]): number[] {
  if (!img) return fallback;
  try {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 40;
    const ctx = canvas.getContext('2d')!; ctx.drawImage(img, 0, 0, 40, 40);
    const data = ctx.getImageData(0, 0, 40, 40).data, bins = new Map<string, {n:number; r:number; g:number; b:number}>();
    for (let i = 0; i < data.length; i += 4) {
      const [r,g,b,a] = [data[i],data[i+1],data[i+2],data[i+3]], hi = Math.max(r,g,b), lo = Math.min(r,g,b);
      if (a < 200 || hi < 40 || lo > 215 || hi - lo < 40) continue;
      const key = `${r>>5},${g>>5},${b>>5}`, bin = bins.get(key) || {n:0,r:0,g:0,b:0};
      bin.n++; bin.r+=r; bin.g+=g; bin.b+=b; bins.set(key,bin);
    }
    const best = [...bins.values()].sort((a,b)=>b.n-a.n)[0];
    return best && best.n >= 12 ? [best.r/best.n,best.g/best.n,best.b/best.n] : fallback;
  } catch { return fallback; }
}
const norm = (rgb: number[]) => { const f = 165 / Math.max(...rgb, 1); return rgb.map(v => Math.min(255,v*f)); };
const color = (rgb:number[], f:number) => `rgb(${rgb.map(v=>Math.round(v*f)).join(',')})`;
export function makeBintvPoster(teams: string[], tournament: string | undefined, league: string): Promise<string | null> {
  const key = JSON.stringify([teams,tournament,league]); if (cache.has(key)) return cache.get(key)!;
  const promise = (async () => {
    if (!teams.length) return null;
    const [a,b,l] = await Promise.all([loadImage(teams[0]),loadImage(teams[1] || ''),loadImage(tournament || '')]);
    if (!a && !b) return null;
    const cv = document.createElement('canvas'); cv.width=960; cv.height=540;
    const ctx=cv.getContext('2d'); if (!ctx) return null;
    ctx.scale(1.2,1.2); ctx.imageSmoothingEnabled=true; ctx.imageSmoothingQuality='high';
    const ca=norm(tone(a,[22,140,75])), cb=norm(tone(b,[20,45,110]));
    if (Math.abs(ca[0]-cb[0])+Math.abs(ca[1]-cb[1])+Math.abs(ca[2]-cb[2])<90) cb.splice(0,3,24,44,96);
    const half=(points:number[][],c:number[],x:number,img:HTMLImageElement|null)=>{
      ctx.save();ctx.beginPath();points.forEach(([px,py],i)=>i?ctx.lineTo(px,py):ctx.moveTo(px,py));ctx.closePath();ctx.clip();
      const g=ctx.createLinearGradient(x-200,0,x+260,450);g.addColorStop(0,color(c,.95));g.addColorStop(1,color(c,.42));ctx.fillStyle=g;ctx.fillRect(0,0,800,450);
      if(img){ctx.globalAlpha=.11;const r=520/Math.max(img.width,img.height);ctx.drawImage(img,x-img.width*r/2,225-img.height*r/2,img.width*r,img.height*r);}ctx.restore();
    };
    const one=!teams[1] || teams[0]===teams[1];
    if(one)half([[0,0],[800,0],[800,450],[0,450]],ca,400,a);
    else {half([[0,0],[496,0],[352,450],[0,450]],ca,150,a);half([[496,0],[800,0],[800,450],[352,450]],cb,650,b);}
    const shade=ctx.createLinearGradient(0,245,0,450);shade.addColorStop(0,'transparent');shade.addColorStop(1,'rgba(0,0,0,.55)');ctx.fillStyle=shade;ctx.fillRect(0,0,800,450);
    const logo=(img:HTMLImageElement|null,x:number,y:number,w:number,h=w)=>{if(!img)return;const r=Math.min(w/img.width,h/img.height);ctx.save();ctx.shadowColor='rgba(0,0,0,.5)';ctx.shadowBlur=24;ctx.shadowOffsetY=6;ctx.drawImage(img,x-img.width*r/2,y-img.height*r/2,img.width*r,img.height*r);ctx.restore();};
    if(one)logo(a,400,205,280);else { logo(a,190,215,200);logo(b,610,215,200);if(l)logo(l,412,215,190,150);else {ctx.font='900 44px Arial,sans-serif';ctx.textAlign='center';ctx.fillStyle='#ffd166';ctx.fillText('VS',412,230);} }
    ctx.textAlign='left';ctx.font='italic 800 32px Arial,sans-serif';ctx.fillStyle='#fff';ctx.shadowColor='rgba(0,0,0,.6)';ctx.shadowBlur=8;ctx.fillText(league.slice(0,28),30,424);
    try {return cv.toDataURL('image/jpeg',.9);} catch{return null;}
  })(); remember(cache,key,promise,96);return promise;
}
